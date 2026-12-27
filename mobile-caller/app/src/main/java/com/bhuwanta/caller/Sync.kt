package com.bhuwanta.caller

import android.Manifest.permission.READ_CALL_LOG
import android.content.Context
import android.content.Intent
import android.provider.CallLog.Calls
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import org.json.JSONObject

/**
 * After every call: tell the CRM about it, find the recording, upload it. The phone's own call log is
 * the source of truth, so a call is still picked up after a restart, a crash or a day without internet.
 */
object Sync {
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun now(c: Context) { WorkManager.getInstance(c).enqueueUniqueWork("now", ExistingWorkPolicy.REPLACE,
        OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(online).setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST).build()) }
    fun later(c: Context, seconds: Long) { WorkManager.getInstance(c).enqueueUniqueWork("later", ExistingWorkPolicy.REPLACE,
        OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(online).setInitialDelay(seconds, TimeUnit.SECONDS).build()) }
    fun everyQuarterHour(c: Context) { WorkManager.getInstance(c).enqueueUniquePeriodicWork("regular", ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(online).build()) }

    fun unpaired(c: Context) {
        Store.unpair()
        c.stopService(Intent(c, ReadyService::class.java))
        WorkManager.getInstance(c).cancelAllWork()
        Notes.problem(c, "This phone was removed from the CRM. Open the app to pair it again.")
    }
}

class SyncWorker(private val c: Context, params: WorkerParameters) : Worker(c, params) {
    override fun getForegroundInfo() = ForegroundInfo(Notes.SYNC, Notes.build(c, "Saving calls"))

    override fun doWork(): Result {
        if (!Store.paired) return Result.success()
        lock.lock() // a new call stops the last run, which may still be finishing a request
        try {
            if (isStopped) return Result.success()
            readCallLog()
            val waiting = send()
            tidy()
            checkIn(waiting)
            if (waiting > 0) Sync.later(c, if (runAttemptCount == 0 && Store.calls().any { it.serverId != null && it.file == null && fresh(it) }) 30 else 300)
        } catch (e: UnpairedException) {
            Sync.unpaired(c)
        } catch (e: IOException) {
            Log.w("Caller", "No connection, trying again soon", e)
            Sync.later(c, 60)
        } finally { lock.unlock() }
        return Result.success()
    }

    private fun readCallLog() {
        if (!Setup.has(c, READ_CALL_LOG)) return
        Thread.sleep(1500) // Android writes the entry just after the call ends
        val calls = Store.calls()
        var lastId = Store.lastLogId; var lastDate = Store.lastLogDate
        val columns = arrayOf(Calls._ID, Calls.NUMBER, Calls.DATE, Calls.DURATION, Calls.TYPE, Calls.NUMBER_PRESENTATION, Calls.PHONE_ACCOUNT_COMPONENT_NAME)
        // By id, because a call that began earlier can end, and be written, later. By date if the log was cleared.
        c.contentResolver.query(Calls.CONTENT_URI, columns, "${Calls.DATE} >= ? AND (${Calls._ID} > ? OR ${Calls.DATE} > ?)", arrayOf("${Store.since}", "$lastId", "$lastDate"), "${Calls._ID} ASC")?.use { q ->
            while (q.moveToNext()) {
                val id = q.getLong(0); val date = q.getLong(2)
                lastId = id; lastDate = maxOf(lastDate, date)
                val direction = when (q.getInt(4)) { Calls.OUTGOING_TYPE -> "outgoing"; Calls.INCOMING_TYPE, Calls.MISSED_TYPE, Calls.REJECTED_TYPE -> "incoming"; else -> null } ?: continue
                if (q.getString(6).orEmpty().substringBefore('/') in INTERNET_CALLS) continue
                val answered = q.getInt(4) == Calls.OUTGOING_TYPE || q.getInt(4) == Calls.INCOMING_TYPE
                val call = JSONObject().put("key", "$date-$id").put("number", if (q.getInt(5) == Calls.PRESENTATION_ALLOWED) q.getString(1).orEmpty() else "")
                    .put("direction", direction).put("start", date).put("seconds", if (answered) q.getInt(3) else 0)
                val dialing = Store.dialing
                if (direction == "outgoing" && dialing != null && date in dialing.second - 5_000..dialing.second + 120_000) { call.put("crmId", dialing.first); Store.setDialing(null) }
                if (calls.none { it.key == call.getString("key") }) calls += SavedCall(call)
            }
        }
        Store.save(calls, lastId, lastDate)
    }

    /** Returns how many calls still wait for a report or an upload. */
    private fun send(): Int {
        val calls = Store.calls()
        val done = mutableSetOf<String>()
        fun keep() = Store.save(calls.filter { it.key !in done })
        for (call in calls) {
            if (isStopped) break
            if (call.serverId == null) {
                val r = Api.post("calls/report", JSONObject().put("key", call.key).put("number", call.number).put("direction", call.direction).put("startedAt", call.start)
                    .put("durationSeconds", call.seconds).put("phoneNow", System.currentTimeMillis()).apply { call.crmId?.let { put("callId", it) } })
                if (r.code == 400) { done += call.key; keep(); continue } // the server will never take it
                if (!r.ok) continue
                call.serverId = r.body.getString("id")
                if (r.body.optString("recording") !in listOf("pending", "uploading")) done += call.key
                keep()
            }
        }
        for (call in calls) {
            if (isStopped) break
            if (call.key in done || call.serverId == null) continue
            if (recording(call, calls)) { done += call.key; keep() }
        }
        return calls.count { it.key !in done }
    }

    private fun fresh(call: SavedCall) = System.currentTimeMillis() < call.start + call.seconds * 1000L + LOOK_FOR_MS

    /** True when there is nothing left to do for this call. */
    private fun recording(call: SavedCall, all: List<SavedCall>): Boolean {
        val id = JSONObject().put("callId", call.serverId)
        val file = call.file?.let(::File)?.takeIf { it.exists() } ?: run {
            call.uploadUrl = null
            if (!Setup.filesAllowed(c)) return false // looked for again once access is given
            val next = all.filter { it.start > call.start && it.seconds > 0 }.minOfOrNull { it.start }
            when (val pick = look(call, next)) {
                is Matcher.Found -> File(pick.path).also { call.file = it.path }
                else -> {
                    if (fresh(call)) return false
                    if (Api.post("recordings/finish", id.put("none", if (pick is Matcher.Unsure) "needs_check" else "missing")).ok) {
                        if (++Store.missing >= 3) Notes.problem(c, "Your calls are not being recorded. Turn on auto-record for all calls in the phone app.")
                        return true
                    }
                    return false
                }
            }
        }
        val mime = Recordings.mime(file) ?: return true
        repeat(2) {
            if (call.uploadUrl == null) {
                val r = Api.post("recordings/start", JSONObject().put("callId", call.serverId).put("size", file.length()).put("mime", mime))
                if (r.body.optBoolean("done")) return sent(file)
                if (r.code == 400) return true
                if (!r.ok) return false // Drive is full or not connected; the file waits here
                call.uploadUrl = r.body.getString("url"); Store.save(all.toList())
            }
            when (Api.upload(call.uploadUrl!!, file, mime) { isStopped }) {
                Api.Upload.DONE -> { if (Api.post("recordings/finish", id).ok) return sent(file); call.uploadUrl = null }
                Api.Upload.NEW_LINK -> call.uploadUrl = null
                Api.Upload.RETRY -> return false
            }
        }
        return false
    }

    /** Recorders take a few seconds to finish the file, so a call that just ended is given up to 40 seconds. */
    private fun look(call: SavedCall, next: Long?): Matcher.Pick {
        val tries = if (System.currentTimeMillis() < call.start + call.seconds * 1000L + 120_000) 12 else 1
        var pick: Matcher.Pick = Matcher.Nothing
        for (i in 1..tries) {
            pick = Matcher.pick(call.number, call.start, call.seconds, Recordings.since(call.start, Store.sent().keys), next)
            if (pick is Matcher.Found && Recordings.settled(File(pick.path))) return pick
            if (isStopped || i == tries) break
            Thread.sleep(3000)
        }
        // Found but still being written: treat as not there yet.
        return if (pick is Matcher.Found) Matcher.Nothing else pick
    }

    private fun sent(file: File): Boolean {
        Store.saveSent(Store.sent() + (file.path to System.currentTimeMillis()))
        Store.missing = 0; Store.lastRecording = System.currentTimeMillis(); Notes.clearProblem(c)
        return true
    }

    /** Deletes the phone's copy a week after it was safely in Google Drive. */
    private fun tidy() {
        val sent = Store.sent(); val old = System.currentTimeMillis() - 7 * 86_400_000L
        val keep = sent.filter { (path, at) -> at > old || !(File(path).let { !it.exists() || it.delete() }) }
        if (keep.size != sent.size) Store.saveSent(keep)
    }

    private fun checkIn(waiting: Int) {
        val push = try { Tasks.await(FirebaseMessaging.getInstance().token, 20, TimeUnit.SECONDS) } catch (e: Exception) { Log.w("Caller", "No Firebase token yet", e); null }
        Api.post("health", JSONObject().put("pushToken", push).put("appVersion", BuildConfig.VERSION_NAME)
            .put("health", Setup.health(c).put("missingStreak", Store.missing).put("waiting", waiting)))
    }

    private companion object {
        val lock = ReentrantLock()
        /** A recording not found this long after the call is reported as missing. */
        const val LOOK_FOR_MS = 10 * 60_000L
        /** Some of these add their internet calls to the call log. The phone cannot record them. */
        val INTERNET_CALLS = setOf("com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger")
    }
}
