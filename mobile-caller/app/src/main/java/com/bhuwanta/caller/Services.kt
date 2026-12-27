package com.bhuwanta.caller

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

object Notes {
    const val READY = 1; const val PROBLEM = 2; const val SYNC = 3
    fun build(c: Context, text: String, problem: Boolean = false): Notification {
        val m = c.getSystemService(NotificationManager::class.java)
        m.createNotificationChannel(NotificationChannel("ready", "Ready for calls", NotificationManager.IMPORTANCE_LOW))
        m.createNotificationChannel(NotificationChannel("problem", "Problems", NotificationManager.IMPORTANCE_HIGH))
        val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(c, if (problem) "problem" else "ready").setSmallIcon(R.drawable.ic_call).setContentTitle(c.getString(R.string.app_name))
            .setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(open).setOngoing(!problem).setAutoCancel(problem).build()
    }
    fun problem(c: Context, text: String) = c.getSystemService(NotificationManager::class.java).notify(PROBLEM, build(c, text, true))
    fun clearProblem(c: Context) = c.getSystemService(NotificationManager::class.java).cancel(PROBLEM)
}

/** The "Ready for calls" notification. It keeps the phone from putting the app to sleep. */
class ReadyService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(this, Notes.READY, Notes.build(this, "Ready for calls"), if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
        if (!Store.paired) { stopSelf(); return START_NOT_STICKY }
        return START_STICKY
    }
    companion object {
        fun start(c: Context) {
            if (Store.paired) try { c.startForegroundService(Intent(c, ReadyService::class.java)) } catch (e: Exception) { Log.w("Caller", "Android did not allow the service now", e) }
        }
    }
}

/** Signals from the CRM arrive here, even when the screen is off. */
class SignalService : FirebaseMessagingService() {
    override fun onMessageReceived(m: RemoteMessage) {
        val id = m.data["callId"] ?: return
        if (m.data["type"] != "dial") return
        try { Dialer.onSignal(this, id) } catch (e: UnpairedException) { Sync.unpaired(this) } catch (e: Exception) { Log.w("Caller", "Could not take the call", e) }
        ReadyService.start(this)
    }
    override fun onNewToken(token: String) { if (Store.paired) Sync.now(this) }
}

/** A call ended, the phone restarted, or the app was updated. */
class PhoneReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (!Store.paired) return
        when (i.action) {
            TelephonyManager.ACTION_PHONE_STATE_CHANGED -> if (i.getStringExtra(TelephonyManager.EXTRA_STATE) == TelephonyManager.EXTRA_STATE_IDLE) Sync.now(c)
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> { ReadyService.start(c); Sync.everyQuarterHour(c); Sync.now(c) }
        }
    }
}
