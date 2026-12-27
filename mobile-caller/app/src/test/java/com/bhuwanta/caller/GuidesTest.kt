package com.bhuwanta.caller

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GuidesTest {
    @Test fun `every brand gets steps and is told when the tick turns green`() {
        for (b in Guides.Brand.entries) for (g in listOf(Guides.battery(b), Guides.autoRecord(b, false))) {
            assertTrue(g.steps.size >= 2); assertTrue(g.green.isNotBlank()); assertTrue(g.help.isNotEmpty()); assertEquals("", g.warning)
        }
    }

    @Test fun `vivo and iQOO are sent past the switch to Unrestricted`() {
        assertEquals(Guides.Brand.VIVO, Guides.brand("vivo"))
        val g = Guides.battery(Guides.Brand.VIVO)
        assertTrue(g.steps.any { "WORDS" in it }); assertTrue(g.steps.any { "Unrestricted" in it }); assertTrue("Unrestricted" in g.green)
        assertFalse("Unrestricted" in Guides.battery(Guides.Brand.SAMSUNG).green)
    }

    @Test fun `phone makers are recognised whatever the capitals`() {
        assertEquals(Guides.Brand.SAMSUNG, Guides.brand("Samsung")); assertEquals(Guides.Brand.XIAOMI, Guides.brand("Xiaomi"))
        assertEquals(Guides.Brand.OPPO, Guides.brand("OnePlus")); assertEquals(Guides.Brand.OTHER, Guides.brand("Nokia"))
    }

    @Test fun `Google's phone app brings a warning`() = assertTrue("Google" in Guides.autoRecord(Guides.Brand.XIAOMI, true).warning)

    @Test fun `pairing again warns about recordings still waiting`() {
        assertTrue("waiting" in Guides.pair(true).warning); assertEquals("", Guides.pair(false).warning)
        assertTrue(Guides.pair(false).help.any { "Type the code instead" in it })
    }
}
