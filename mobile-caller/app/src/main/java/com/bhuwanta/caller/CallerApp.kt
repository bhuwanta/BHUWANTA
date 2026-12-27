package com.bhuwanta.caller

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import org.json.JSONObject

class CallerApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Store.init(this)
        startFirebase()
        if (Store.paired) Sync.everyQuarterHour(this)
    }

    /** The Firebase details come from the CRM when the phone is paired, so none are inside the APK. */
    fun startFirebase() {
        val f = Store.firebase ?: return
        if (FirebaseApp.getApps(this).isNotEmpty()) return
        val j = JSONObject(f)
        FirebaseApp.initializeApp(this, FirebaseOptions.Builder().setProjectId(j.getString("projectId")).setApplicationId(j.getString("appId"))
            .setApiKey(j.getString("apiKey")).setGcmSenderId(j.getString("senderId")).build())
    }
}
