package com.bhuwanta.caller

/** The help behind the "i" button on each setup step. Plain data, so it is tested without a phone. */
class Guide(val title: String, val steps: List<String>, val green: String, val help: List<String> = emptyList(), val warning: String = "")

object Guides {
    enum class Brand(val label: String) { VIVO("vivo / iQOO"), SAMSUNG("Samsung"), XIAOMI("Xiaomi / Redmi / POCO"), OPPO("OPPO / realme / OnePlus"), OTHER("this phone") }

    fun brand(manufacturer: String) = when (manufacturer.lowercase()) {
        "vivo", "iqoo" -> Brand.VIVO
        "samsung" -> Brand.SAMSUNG
        "xiaomi", "redmi", "poco" -> Brand.XIAOMI
        "oppo", "realme", "oneplus" -> Brand.OPPO
        else -> Brand.OTHER
    }

    /** Google's phone app keeps its recordings where no other app can read them. */
    const val GOOGLE_DIALER = "com.google.android.dialer"

    private const val INSTANT = "As soon as you allow it and come back to this app."

    val permissions = Guide("Allow calls and notifications",
        listOf("Tap Allow below.", "Android asks a few questions, one after another. Tap Allow on every one."),
        "$INSTANT All of them must be allowed.",
        listOf("If no question appears, Android opens the app's settings page instead. Tap Permissions, then allow Phone, Call logs and Notifications."))

    val files = Guide("Allow all files",
        listOf("Tap Allow below.", "Switch on “Allow access to manage all files”. If you see a list of apps, open Bhuwanta Caller first.", "Go back to this app."),
        INSTANT,
        listOf("The app looks only for call recordings. It does not open WhatsApp, photos or videos."))

    val overlay = Guide("Display over other apps",
        listOf("Tap Allow below.", "Switch on “Allow display over other apps”. If you see a list of apps, open Bhuwanta Caller first.", "Go back to this app."),
        INSTANT,
        listOf("If the switch is grey: open the phone's Settings → Apps → Bhuwanta Caller, tap ⋮ at the top right and choose “Allow restricted settings”. Then try again."))

    val sim = Guide("SIM for calls",
        listOf("Tap Choose below.", "Pick the company SIM. Calls started from the CRM go out on it."),
        "As soon as you pick a SIM.",
        listOf("If you change the SIM card later, choose it here again."))

    fun battery(brand: Brand) = Guide("Turn off battery saving",
        listOf("Tap Open setting below.") + when (brand) {
            Brand.VIVO -> listOf(
                "Tap Set now (or Allow).",
                "Leave the “Allow background usage” switch ON. Do not switch it off.",
                "Tap the WORDS “Allow background usage”, not the switch. A new page opens.",
                "Choose Unrestricted.",
                "Go back to this app.",
                "One more for vivo and iQOO: open the phone's Settings, search for Autostart and switch it on for Bhuwanta Caller.")
            Brand.SAMSUNG -> listOf(
                "Tap Allow.",
                "One more for Samsung: open the phone's Settings → Battery → Background usage limits → Never sleeping apps, and add Bhuwanta Caller.")
            Brand.XIAOMI -> listOf(
                "Tap Allow.",
                "One more for Xiaomi, Redmi and POCO: open the phone's Settings → Apps → Bhuwanta Caller. Switch on Autostart, and set Battery saver to No restrictions.")
            Brand.OPPO -> listOf(
                "Tap Allow.",
                "One more for OPPO, realme and OnePlus: open the phone's Settings → Apps → Bhuwanta Caller → Battery usage. Allow background activity and auto launch.")
            Brand.OTHER -> listOf("Tap Allow.")
        },
        "As soon as battery saving is really off for this app and you come back here." + if (brand == Brand.VIVO) " The switch alone is not enough: it turns green only after you choose Unrestricted." else "",
        listOf(
            "Still not green? Open the phone's Settings and search for “Battery optimisation”. Show All apps, find Bhuwanta Caller and choose Don't optimise.",
            "Names can be a little different on your phone. Look for Unrestricted, No restrictions or Don't optimise.",
            "Without this step, the phone can miss calls from the CRM after it has been idle for a while."))

    fun autoRecord(brand: Brand, googleDialer: Boolean) = Guide("Turn on auto-record",
        listOf("Tap Open phone app below.") + when (brand) {
            Brand.SAMSUNG -> listOf("Tap ⋮ at the top right → Settings.", "Tap Record calls → Auto record calls.", "Switch it on and choose All calls.")
            else -> listOf("Open its Settings: tap ⋮ or the gear icon.", "Tap Call recording (it may be called Record settings).", "Turn on Record all calls automatically. Choose all numbers, not only selected ones.")
        } + listOf(
            "Pair this phone with the CRM if you have not done it yet.",
            "Make a test call: on the laptop, open CRM → Leads and click Call on a lead with a number you can answer.",
            "Answer it, talk for about 20 seconds, then hang up.",
            "Keep the internet on and wait a minute or two. Then look here again."),
        "After the first recorded call is saved in the CRM. Turning the setting on does not make it green by itself, because the app cannot see that setting. It only knows once a recording arrives.",
        listOf(
            "Still not green after a test call? Check that the call was answered, that auto-record is on for all calls, and that this phone has internet.",
            "Steps 1 and 2 must be green too, or the app cannot find the recording.",
            "Pairing this phone again clears this tick. It comes back after the next recorded call.",
            "No Call recording in the phone app's settings? Tell the Bhuwanta office the phone's model."),
        if (googleDialer) "This phone uses Google's phone app. Its recordings usually cannot be read by other apps, so they may never reach the CRM. If the phone has its own calling app, make that the default. Otherwise tell the Bhuwanta office before you rely on this phone." else "")

    fun pair(paired: Boolean) = Guide("Pair with the CRM",
        listOf(
            "On the laptop, open bhuwanta.com/crm and log in with your own login. Calls you start with that login will dial on this phone.",
            "Open Leads and click Pair phone at the top. If a phone was paired before, that button says Phone connected or Phone offline.",
            "Click Show QR code (or Pair a different phone).",
            "On this phone, tap Scan QR code below and allow the camera.",
            "Point the phone at the code on the laptop and hold still until it closes."),
        "As soon as the CRM accepts the code. The card then says ✓ Paired, and the laptop shows Phone connected. It needs internet on this phone.",
        listOf(
            (if (paired) "Can't scan? In the CRM, remove this phone first. Then “Type the code instead” appears at the bottom of this screen." else "Can't scan? Tap “Type the code instead” at the bottom of this screen and type the 10 letters and numbers shown under the QR code."),
            "Each code works once, for 5 minutes. If it says wrong or expired, make a new one on the laptop.",
            "One login has one phone. Pairing a new phone disconnects the old one.",
            "It stays green until the phone is removed in the CRM or another phone is paired with your login.",
            "No Pair phone button? Your login needs Edit access to Leads. Ask the Super Admin."),
        if (paired) "Before pairing again, check that no recordings are waiting to upload. Pairing again clears the ones still waiting." else "")
}
