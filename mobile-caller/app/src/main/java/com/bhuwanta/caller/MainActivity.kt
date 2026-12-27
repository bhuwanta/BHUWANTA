package com.bhuwanta.caller

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.telecom.TelecomManager
import android.text.InputType
import android.text.format.DateUtils
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlin.concurrent.thread
import org.json.JSONObject

/** The only screen: what is left to set up, and whether the phone is ready. */
class MainActivity : AppCompatActivity() {
    private val scan = registerForActivityResult(ScanContract()) { r -> r.contents?.let(::pairFromQr) }
    private val ask = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { got ->
        // Refused twice: Android will not show the question again, so open the app's settings page.
        if (got.any { !it.value && !shouldShowRequestPermissionRationale(it.key) }) openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
    }
    private var pairing = false
    private var problem = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.main)
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<ScrollView>(R.id.page)) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom); insets
        }
    }

    override fun onResume() {
        super.onResume()
        show()
        if (Store.paired) { ReadyService.start(this); Sync.now(this) }
    }

    private fun show() {
        val steps = findViewById<LinearLayout>(R.id.steps).apply { removeAllViews() }
        val permissions = Setup.permissions.all { Setup.has(this, it) }
        val ready = Store.paired && Setup.ready(this)
        findViewById<TextView>(R.id.status).text = when {
            pairing -> "Pairing..."
            problem.isNotEmpty() -> problem
            !Store.paired -> "Finish the steps below, then pair this phone with your CRM login."
            !ready -> "Paired with ${Store.person}. Finish the steps marked below."
            else -> buildString {
                append("✓ Ready for calls\nPaired with ${Store.person}")
                val waiting = Store.calls().size
                if (waiting > 0) append("\n$waiting waiting to upload")
                append(if (Store.lastRecording > 0) "\nLast recording saved ${DateUtils.getRelativeTimeSpanString(Store.lastRecording)}" else "\nNo recording yet. Make a test call from the CRM.")
                if (Store.missing > 0) append("\n⚠ ${Store.missing} answered call(s) had no recording")
            }
        }

        step(steps, "1. Allow calls and notifications", "Lets the CRM dial on this phone and see when a call ends.", permissions, "Allow") { ask.launch(Setup.permissions) }
        if (Build.VERSION.SDK_INT >= 30) step(steps, "2. Allow all files", "Lets the app find the recordings this phone makes.", Setup.filesAllowed(this), "Allow") { openSettings(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION) }
        step(steps, "3. Display over other apps", "Lets the phone dial while the screen is off. If it is greyed out: App info → ⋮ → Allow restricted settings.", Setup.overlayAllowed(this), "Allow") { openSettings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) }
        step(steps, "4. Turn off battery saving", "Keeps the app awake between calls.", Setup.batteryFree(this), "Turn off") { batteryScreen() }
        step(steps, "5. Turn on auto-record", "In your phone app: Settings → Call recording → record all calls automatically. This is ticked after the first saved recording.", Store.lastRecording > 0, "Open phone app") { startActivity(Intent(Intent.ACTION_DIAL)) }
        if (Dialer.sims(this).size > 1) step(steps, "6. SIM for calls", "Calls go out on: ${simName(Dialer.sims(this).firstOrNull { it.id == Store.sim } ?: Dialer.sims(this)[0])}", Store.sim != null, "Choose", always = true) { chooseSim() }
        step(steps, if (Store.paired) "Paired" else "Pair with the CRM", if (Store.paired) "To use another login, pair again." else "On the laptop: CRM → Leads → Pair phone.", Store.paired, "Scan QR code", always = true) {
            scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Point at the code on the laptop").setBeepEnabled(false).setOrientationLocked(true))
        }
        if (!Store.paired) button(steps, "Type the code instead") { typeCode() }
    }

    private fun step(into: LinearLayout, title: String, text: String, done: Boolean, action: String, always: Boolean = false, go: () -> Unit) {
        val card = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundResource(R.drawable.card); setPadding(dp(16), dp(14), dp(16), dp(14)) }
        into.addView(card, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12) })
        card.addView(TextView(this).apply { this.text = if (done) "✓ $title" else title; setTextColor(getColor(if (done) R.color.ok else R.color.navy)); setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f); setTypeface(typeface, android.graphics.Typeface.BOLD) })
        card.addView(TextView(this).apply { this.text = text; setTextColor(getColor(R.color.muted)); setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f); setPadding(0, dp(4), 0, 0) })
        if (!done || always) button(card, action, go)
    }

    private fun button(into: LinearLayout, label: String, go: () -> Unit) = into.addView(Button(this).apply {
        text = label; isAllCaps = false; setTextColor(getColor(android.R.color.white)); setBackgroundResource(R.drawable.button); gravity = Gravity.CENTER; minHeight = dp(48); stateListAnimator = null
        setOnClickListener { go() }
    }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12) })

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun openSettings(action: String) = try { startActivity(Intent(action, "package:$packageName".toUri())) } catch (_: Exception) { startActivity(Intent(Settings.ACTION_SETTINGS)) }

    @SuppressLint("BatteryLife") // the app is installed directly, and staying awake is its whole job
    private fun batteryScreen() = openSettings(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)

    @SuppressLint("MissingPermission")
    private fun simName(h: android.telecom.PhoneAccountHandle) = getSystemService(TelecomManager::class.java).getPhoneAccount(h)?.label?.toString() ?: "SIM"
    private fun chooseSim() {
        val sims = Dialer.sims(this)
        AlertDialog.Builder(this).setTitle("SIM for calls").setItems(sims.map(::simName).toTypedArray()) { _, i -> Store.sim = sims[i].id; show() }.show()
    }

    private fun typeCode() {
        val box = EditText(this).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS; hint = "10-letter code" }
        AlertDialog.Builder(this).setTitle("Code from the CRM").setView(box).setPositiveButton("Pair") { _, _ -> pair(BuildConfig.ONLY_SERVER.ifEmpty { "http://10.0.2.2:3000" }, box.text.toString()) }.setNegativeButton("Cancel", null).show()
    }

    private fun pairFromQr(text: String) {
        val u = Uri.parse(text)
        val code = if (u.scheme == "bhuwantacaller") u.getQueryParameter("c") else null
        if (code == null) { problem = "That is not a Bhuwanta pairing code. On the laptop: CRM → Leads → Pair phone."; show(); return }
        pair(BuildConfig.ONLY_SERVER.ifEmpty { u.getQueryParameter("s").orEmpty() }, code)
    }

    private fun pair(server: String, code: String) {
        if (pairing) return
        pairing = true; problem = ""; show()
        thread {
            val error = try {
                val r = Api.post("pair", JSONObject().put("code", code).put("model", "${Build.MANUFACTURER} ${Build.MODEL}").put("androidVersion", Build.VERSION.RELEASE).put("appVersion", BuildConfig.VERSION_NAME), server, null)
                if (r.ok) { Store.pair(server, r.body.getString("token"), r.body.optString("name"), r.body.getJSONObject("firebase").toString()); "" } else r.body.optString("error").ifEmpty { "Could not pair (${r.code}). Please try again." }
            } catch (_: Exception) { "No connection. Check the internet on this phone and try again." }
            runOnUiThread {
                pairing = false; problem = error
                if (error.isEmpty()) { (application as CallerApp).startFirebase(); ReadyService.start(this); Sync.everyQuarterHour(this); Sync.now(this) }
                if (!isDestroyed) show()
            }
        }
    }
}
