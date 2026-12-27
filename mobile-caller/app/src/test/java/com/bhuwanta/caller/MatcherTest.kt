package com.bhuwanta.caller

import com.bhuwanta.caller.Matcher.Audio
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MatcherTest {
    private val start = 1_800_000_000_000L
    private val number = "+919876543210"
    /** A file finished [after] seconds after the call began, [length] seconds long. */
    private fun audio(name: String, after: Int, length: Int?, folder: Boolean = true) = Audio("/storage/emulated/0/Recordings/Call/$name", start + after * 1000L, length?.times(1000L), folder)
    private fun pick(seconds: Int, vararg files: Audio, next: Int? = null, number: String = this.number) =
        when (val p = Matcher.pick(number, start, seconds, files.toList(), next?.let { start + it * 1000L })) { is Matcher.Found -> p.path.substringAfterLast('/'); Matcher.Unsure -> "unsure"; Matcher.Nothing -> "nothing" }

    @Test fun `finds the file named with the number, whatever its format`() {
        assertEquals("Call recording 09876543210_261227.m4a", pick(60, audio("Call recording 09876543210_261227.m4a", 75, 60)))
        assertEquals("98765-43210(1).mp3", pick(60, audio("Ravi.mp3", 76, 60), audio("98765-43210(1).mp3", 75, 60)))
    }
    @Test fun `accepts a lone file named after a contact`() = assertEquals("Ravi.m4a", pick(60, audio("Ravi.m4a", 75, 62)))
    @Test fun `never guesses between two files`() = assertEquals("unsure", pick(60, audio("Ravi.m4a", 75, 62), audio("Anil.m4a", 80, 58)))
    @Test fun `ignores other sounds`() {
        assertEquals("nothing", pick(60, audio("Old call.m4a", -30, 60)))
        assertEquals("nothing", pick(60, audio("Too short.m4a", 75, 5)))
        assertEquals("nothing", pick(60, audio("Too long.m4a", 75, 400)))
        assertEquals("nothing", pick(60, audio("Much later.m4a", 900, 60)))
        assertEquals("unsure", pick(60, audio("Voice memo.m4a", 75, 60, folder = false)))
    }
    @Test fun `works when the phone cannot read the length`() = assertEquals("9876543210.amr", pick(60, audio("9876543210.amr", 75, null)))
    @Test fun `includes ringing time in the recording`() = assertEquals("Ravi.m4a", pick(10, audio("Ravi.m4a", 52, 50)))
    @Test fun `a short call does not take the recording of the next call to the same person`() {
        val second = audio("9876543210 b.m4a", 60, 40)
        assertEquals("nothing", pick(2, second, next = 15))
        assertEquals("9876543210 a.m4a", pick(2, second, audio("9876543210 a.m4a", 10, 2), next = 15))
    }
    @Test fun `hidden numbers match by time and length only`() {
        assertEquals("Private.m4a", pick(30, audio("Private.m4a", 40, 30), number = ""))
        assertTrue(pick(30, number = "") == "nothing")
    }
}
