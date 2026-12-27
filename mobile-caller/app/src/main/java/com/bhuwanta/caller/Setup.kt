package com.bhuwanta.caller

import android.Manifest.permission.CALL_PHONE
import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.READ_CALL_LOG
import android.Manifest.permission.READ_EXTERNAL_STORAGE
import android.Manifest.permission.READ_PHONE_STATE
import android.Manifest.permission.WRITE_EXTERNAL_STORAGE
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import org.json.JSONObject

/** What the phone has been allowed to do so far. */
object Setup {
    fun has(c: Context, permission: String) = ContextCompat.checkSelfPermission(c, permission) == PackageManager.PERMISSION_GRANTED
    fun filesAllowed(c: Context) = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else has(c, WRITE_EXTERNAL_STORAGE)
    fun overlayAllowed(c: Context) = Settings.canDrawOverlays(c)
    fun batteryFree(c: Context) = c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName)
    fun notificationsAllowed(c: Context) = Build.VERSION.SDK_INT < 33 || has(c, POST_NOTIFICATIONS)

    /** Asked for together in one go. */
    val permissions: Array<String> = buildList {
        add(CALL_PHONE); add(READ_PHONE_STATE); add(READ_CALL_LOG)
        if (Build.VERSION.SDK_INT >= 33) add(POST_NOTIFICATIONS)
        if (Build.VERSION.SDK_INT < 30) { add(READ_EXTERNAL_STORAGE); add(WRITE_EXTERNAL_STORAGE) }
    }.toTypedArray()

    fun health(c: Context): JSONObject = JSONObject().put("call", has(c, CALL_PHONE)).put("phoneState", has(c, READ_PHONE_STATE)).put("callLog", has(c, READ_CALL_LOG))
        .put("files", filesAllowed(c)).put("overlay", overlayAllowed(c)).put("battery", batteryFree(c)).put("notifications", notificationsAllowed(c))

    fun ready(c: Context) = health(c).run { keys().asSequence().all { getBoolean(it) } }
}
