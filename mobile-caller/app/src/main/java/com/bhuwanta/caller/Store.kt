package com.bhuwanta.caller

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/** Everything the app remembers. The phone's token is encrypted with a key that never leaves the phone. */
object Store {
    private lateinit var p: SharedPreferences
    fun init(c: Context) { p = c.getSharedPreferences("caller", Context.MODE_PRIVATE) }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("token", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder("token", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }
    private fun seal(s: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(c.iv + c.doFinal(s.toByteArray()), Base64.NO_WRAP)
    }
    private fun open(s: String): String? = try {
        val b = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)) }
        String(c.doFinal(b, 12, b.size - 12))
    } catch (_: Exception) { null }

    val token: String? get() = p.getString("token", null)?.let(::open)
    val paired: Boolean get() = p.contains("token")
    val server: String get() = p.getString("server", "") ?: ""
    val person: String get() = p.getString("person", "") ?: ""
    val firebase: String? get() = p.getString("firebase", null)
    private val pairedAt: Long get() = p.getLong("pairedAt", Long.MAX_VALUE)

    /** Calls from before pairing are never looked at: only the time from now on counts. */
    fun pair(server: String, token: String, person: String, firebase: String) = p.edit(commit = true) {
        clear()
        putString("server", server); putString("token", seal(token)); putString("person", person); putString("firebase", firebase)
        putLong("pairedAt", System.currentTimeMillis())
    }
    /** Removed in the CRM, or paired again: forget everything, including the calls still waiting. */
    fun unpair() = p.edit(commit = true) { clear() }

    /** Which SIM calls go out on, when the phone has two. */
    var sim: String?
        get() = p.getString("sim", null)
        set(v) = p.edit { putString("sim", v) }

    /** Last call log entry handled. The id grows with every call; the date covers a cleared call log. */
    val lastLogId: Long get() = p.getLong("lastLogId", 0)
    val lastLogDate: Long get() = maxOf(pairedAt, p.getLong("lastLogDate", 0))
    val since: Long get() = pairedAt

    /** The CRM call being dialled now, so its call log entry can be joined to it. */
    fun setDialing(callId: String?) = p.edit(commit = true) {
        if (callId == null) remove("dialing") else putString("dialing", JSONObject().put("id", callId).put("at", System.currentTimeMillis()).toString())
    }
    val dialing: Pair<String, Long>? get() = p.getString("dialing", null)?.let { JSONObject(it).run { getString("id") to getLong("at") } }

    // --- Calls waiting to be reported or uploaded ---
    fun calls(): MutableList<SavedCall> = JSONArray(p.getString("calls", "[]")).let { a -> MutableList(a.length()) { SavedCall(a.getJSONObject(it)) } }
    fun save(calls: List<SavedCall>, logId: Long? = null, logDate: Long? = null) = p.edit(commit = true) {
        putString("calls", JSONArray(calls.map { it.json }).toString())
        logId?.let { putLong("lastLogId", it) }; logDate?.let { putLong("lastLogDate", it) }
    }

    /** Recordings already sent: never matched to a second call, and deleted from the phone a week later. */
    fun sent(): Map<String, Long> = JSONObject(p.getString("sent", "{}")!!).let { j -> j.keys().asSequence().associateWith { j.getLong(it) } }
    fun saveSent(m: Map<String, Long>) = p.edit(commit = true) { putString("sent", JSONObject(m).toString()) }

    /** Answered calls in a row with no recording: three means auto-record is probably off. */
    var missing: Int
        get() = p.getInt("missing", 0)
        set(v) = p.edit { putInt("missing", v) }
    var lastRecording: Long
        get() = p.getLong("lastRecording", 0)
        set(v) = p.edit { putLong("lastRecording", v) }
    var lastContact: Long
        get() = p.getLong("lastContact", 0)
        set(v) = p.edit { putLong("lastContact", v) }
}

/** One finished call on its way to the CRM. */
class SavedCall(val json: JSONObject) {
    val key: String get() = json.getString("key")
    val number: String get() = json.getString("number")
    val direction: String get() = json.getString("direction")
    val start: Long get() = json.getLong("start")
    val seconds: Int get() = json.getInt("seconds")
    val crmId: String? get() = json.optString("crmId").ifEmpty { null }
    var serverId: String?
        get() = json.optString("serverId").ifEmpty { null }
        set(v) { json.put("serverId", v) }
    var file: String?
        get() = json.optString("file").ifEmpty { null }
        set(v) { json.put("file", v) }
    var uploadUrl: String?
        get() = json.optString("uploadUrl").ifEmpty { null }
        set(v) { json.put("uploadUrl", v) }
}
