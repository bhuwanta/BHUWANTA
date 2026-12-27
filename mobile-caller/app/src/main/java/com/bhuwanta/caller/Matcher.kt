package com.bhuwanta.caller

/** Decides which audio file belongs to a call. Plain Kotlin, so it is tested without a phone. */
object Matcher {
    /** @param savedAt when the file was last written. @param length null when the phone cannot read it. */
    class Audio(val path: String, val savedAt: Long, val length: Long?, val inCallFolder: Boolean)
    sealed interface Pick
    class Found(val path: String) : Pick
    /** Something is there, but not clearly this call's. A guess is never attached. */
    data object Unsure : Pick
    data object Nothing : Pick

    private const val RINGING = 90_000L
    private const val SAVING = 120_000L

    /** @param next start of the next answered call, if there was one: its recording is not ours. */
    fun pick(number: String, start: Long, seconds: Int, files: List<Audio>, next: Long? = null): Pick {
        val talk = seconds * 1000L
        val fits = files.filter { f ->
            val began = f.length?.let { f.savedAt - it }
            // The call log gives when dialling began and how long they talked, not how long it rang.
            f.savedAt >= start + talk - 5_000 && f.savedAt <= start + talk + RINGING + SAVING &&
                (f.length == null || (f.length >= talk * 8 / 10 - 5_000 && f.length <= talk + RINGING + 5_000)) &&
                (next == null || began == null || began < next - 1_000)
        }.sortedBy { it.savedAt }
        val digits = number.filter(Char::isDigit).takeLast(10)
        val named = if (digits.length < 7) emptyList() else fits.filter { it.path.substringAfterLast('/').filter(Char::isDigit).contains(digits) }
        named.firstOrNull()?.let { return Found(it.path) }
        // Many phones name the file after a saved contact, so a lone fit in the call folder is accepted.
        val inFolder = fits.filter { it.inCallFolder }
        return when { inFolder.size == 1 -> Found(inFolder[0].path); fits.isNotEmpty() -> Unsure; else -> Nothing }
    }
}
