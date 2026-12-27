package com.bhuwanta.caller

import android.Manifest.permission.CALL_PHONE
import android.Manifest.permission.READ_PHONE_STATE
import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.util.Log
import org.json.JSONObject

/** Turns a "dial" signal from the CRM into a real call on this phone. */
object Dialer {
    /** The number is only used if the server's answer comes back this fast; a late answer must not dial. */
    private const val FRESH_MS = 10_000L

    /** Runs on a background thread. */
    @SuppressLint("MissingPermission") // checked first
    @Synchronized fun onSignal(c: Context, callId: String) {
        if (!Store.paired) return
        val telecom = c.getSystemService(TelecomManager::class.java)
        if (!Setup.has(c, CALL_PHONE) || !Setup.has(c, READ_PHONE_STATE)) return failed(callId, "no_permission")
        if (telecom.isInCall) return failed(callId, "busy")

        val asked = SystemClock.elapsedRealtime()
        val reply = Api.post("calls/claim", JSONObject().put("callId", callId))
        if (!reply.ok) return // expired, or already taken
        val number = reply.body.optString("number")
        if (SystemClock.elapsedRealtime() - asked > FRESH_MS || !Regex("\\+\\d{8,15}").matches(number)) return failed(callId, "could_not_dial")
        if (telecom.isInCall) return failed(callId, "busy") // a customer rang in that moment

        Store.setDialing(callId)
        try {
            telecom.placeCall(Uri.fromParts("tel", number, null), Bundle().apply { sim(c)?.let { putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, it) } })
        } catch (e: Exception) { Log.w("Caller", "placeCall", e) }
        val until = SystemClock.elapsedRealtime() + 8_000
        while (SystemClock.elapsedRealtime() < until) { if (telecom.isInCall) return; Thread.sleep(250) }
        Store.setDialing(null)
        failed(callId, "could_not_dial")
    }

    private fun failed(callId: String, reason: String) { Api.post("calls/failed", JSONObject().put("callId", callId).put("reason", reason)) }

    @SuppressLint("MissingPermission")
    fun sims(c: Context): List<PhoneAccountHandle> = if (!Setup.has(c, READ_PHONE_STATE)) emptyList() else c.getSystemService(TelecomManager::class.java).callCapablePhoneAccounts

    /** The SIM chosen at setup. Without one, a dual SIM phone would stop and ask on its screen. */
    private fun sim(c: Context): PhoneAccountHandle? = sims(c).let { all -> if (all.size < 2) null else all.firstOrNull { it.id == Store.sim } ?: all[0] }
}
