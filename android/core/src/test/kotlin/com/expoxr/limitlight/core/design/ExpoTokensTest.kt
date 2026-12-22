package com.expoxr.limitlight.core.design

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ExpoTokensTest {
    @Test
    fun brandPaletteMatchesPlan() {
        assertEquals(0xFFF6A800, ExpoTokens.Dark.signature)
        assertEquals(0xFF6174E8, ExpoTokens.Dark.signatureAccent)
        assertEquals(0xFFFDCB61, ExpoTokens.Dark.accent)
        assertEquals(0xFFE5E5EF, ExpoTokens.Dark.text)
        assertEquals(0xFFE5E5EF, ExpoTokens.Light.page)
    }

    @Test
    fun sharedFixturesAreReachable() {
        val dir = File(System.getProperty("limitlight.fixtures"))
        assertTrue(File(dir, "openrouter/credits.json").isFile, "fixtures not found at $dir")
    }
}
