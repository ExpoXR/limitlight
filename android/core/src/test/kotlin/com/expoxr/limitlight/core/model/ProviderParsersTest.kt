package com.expoxr.limitlight.core.model

import java.io.File
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProviderParsersTest {
    private val now = 1_793_977_200_000L

    private fun fixture(relPath: String): String {
        val root = System.getProperty("limitlight.fixtures")
            ?: error("limitlight.fixtures system property not set")
        return File(root, relPath).readText(Charsets.UTF_8)
    }

    @Test
    fun parsesClaudeFixture() {
        val r = ProviderParsers.parseClaudeUsage(fixture("claude/usage.json"), plan = "max", now = now)
        val ok = assertIs<FetchResult.Success>(r)
        assertEquals("max", ok.plan)
        assertEquals(2, ok.windows.size)
        assertEquals("5h", ok.windows[0].label)
        assertEquals(42.5, ok.windows[0].pct)
        assertTrue(ok.windows[0].session)
        assertNotNull(ok.windows[0].resetsAt)
        assertEquals("Week", ok.windows[1].label)
        assertEquals(12.0, ok.windows[1].pct)
    }

    @Test
    fun parsesCodexCloudFixture() {
        val r = ProviderParsers.parseCodexCloudUsage(fixture("codex/wham-usage.json"), now = now)
        val ok = assertIs<FetchResult.Success>(r)
        assertEquals("pro", ok.plan)
        assertEquals(2, ok.windows.size)
        assertEquals("5h", ok.windows[0].label)
        assertEquals(61.0, ok.windows[0].pct)
        assertTrue(ok.windows[0].session)
        assertEquals(1793980800_000L, ok.windows[0].resetsAt)
        assertEquals("Week", ok.windows[1].label)
        assertEquals(22.0, ok.windows[1].pct)
        assertEquals(now + 3600_000L, ok.windows[1].resetsAt)
    }

    @Test
    fun parsesCopilotFixture() {
        val r = ProviderParsers.parseCopilotUsage(fixture("copilot/user.json"), now = now)
        val ok = assertIs<FetchResult.Success>(r)
        assertEquals("individual", ok.plan)
        assertEquals(1, ok.windows.size)
        assertEquals("Month", ok.windows[0].label)
        assertEquals(75.0, ok.windows[0].pct)
        assertEquals("225 of 300 requests", ok.windows[0].note)
        assertNotNull(ok.windows[0].resetsAt)
    }

    @Test
    fun parsesCursorFixture() {
        val r = ProviderParsers.parseCursorUsage(fixture("cursor/usage-summary.json"), now = now)
        val ok = assertIs<FetchResult.Success>(r)
        assertEquals("pro", ok.plan)
        assertEquals(25.0, ok.windows[0].pct)
        assertNotNull(ok.windows[0].resetsAt)
    }

    @Test
    fun parsesOpenRouterFixtures() {
        val credits = assertIs<FetchResult.Success>(
            ProviderParsers.parseOpenRouterCredits(fixture("openrouter/credits.json"), now = now),
        )
        assertEquals("credits", credits.plan)
        assertEquals(25.0, credits.windows[0].pct)
        assertEquals("$2.50 of $10.00", credits.windows[0].note)

        val key = assertIs<FetchResult.Success>(
            ProviderParsers.parseOpenRouterKey(fixture("openrouter/key.json"), now = now),
        )
        assertEquals("key", key.plan)
        assertEquals(25.0, key.windows[0].pct)
        assertEquals("$1.00 of $4.00", key.windows[0].note)
    }

    @Test
    fun parsesGeminiFixtures() {
        val meta = ProviderParsers.parseGeminiLoadCodeAssist(fixture("gemini/loadCodeAssist.json"))
        assertNotNull(meta)
        val quota = assertIs<FetchResult.Success>(
            ProviderParsers.parseGeminiQuota(fixture("gemini/retrieveUserQuota.json"), meta.second, now),
        )
        assertEquals("Daily", quota.windows[0].label)
        assertNotNull(quota.windows[0].pct)
    }

    @Test
    fun extractsCredentialsFromJsonAndRawTokens() {
        val claudeJson = """{"claudeAiOauth":{"accessToken":"sk-ant-oat01-abcdefgh12345678","subscriptionType":"max"}}"""
        val claude = ProviderParsers.extractClaudeCredential(claudeJson)
        assertNotNull(claude)
        assertEquals("sk-ant-oat01-abcdefgh12345678", claude.accessToken)
        assertEquals("max", claude.subscriptionType)

        val codexJson = """{"tokens":{"access_token":"eyJhbGciOiJub25lIn0.e30.sig","refresh_token":"rt_123","account_id":"acct_9"}}"""
        val codex = ProviderParsers.extractCodexCredential(codexJson)
        assertNotNull(codex)
        assertEquals("rt_123", codex.refreshToken)
        assertEquals("acct_9", codex.accountId)

        val payload = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("""{"sub":"auth0|user_42"}""".toByteArray())
        val fakeJwt = "eyJhbGciOiJub25lIn0.$payload.sig"
        val cursor = ProviderParsers.extractCursorCredential(fakeJwt)
        assertNotNull(cursor)
        assertEquals("user_42", cursor.userId)
        assertEquals(fakeJwt, cursor.accessToken)

        val cookie = ProviderParsers.extractCursorCredential("WorkosCursorSessionToken=user_99%3A%3Atok123")
        assertNotNull(cookie)
        assertEquals("user_99", cookie.userId)
        assertEquals("tok123", cookie.accessToken)

        assertNull(ProviderParsers.extractClaudeCredential("   "))
    }
}
