package com.bhuwanta.caller

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlin.concurrent.thread

/** Test builds only: stands in for the Firebase signal on an emulator. The released app does not contain it. */
class TestSignalReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val id = i.getStringExtra("callId") ?: return
        val done = goAsync()
        thread { try { Dialer.onSignal(c, id) } finally { done.finish() } }
    }
}
