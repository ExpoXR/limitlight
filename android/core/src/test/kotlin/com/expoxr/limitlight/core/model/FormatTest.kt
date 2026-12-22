package com.expoxr.limitlight.core.model

import kotlin.test.Test
import kotlin.test.assertEquals

class FormatTest {
    private val t = Thresholds()

    @Test
    fun resetCountdownMatchesThePill() {
        assertEquals("", fmtReset(null, NOW))
        assertEquals("resets <1m", fmtReset(NOW + 20_000, NOW))
        assertEquals("resets <1m", fmtReset(NOW - 5 * MIN, NOW)) // already past
        assertEquals("resets in 12m", fmtReset(NOW + 12 * MIN, NOW))
        assertEquals("resets in 2h 05m", fmtReset(NOW + 125 * MIN, NOW))
        assertEquals("resets in 3d 4h", fmtReset(NOW + (3 * 1440 + 4 * 60) * MIN, NOW))
        assertEquals("resets in 1h 00m", fmtReset(NOW + 60 * MIN, NOW))
    }

    @Test
    fun agoMatchesThePill() {
        assertEquals("just now", fmtAgo(NOW - 20_000, NOW))
        assertEquals("4m ago", fmtAgo(NOW - 4 * MIN, NOW))
        assertEquals("5h ago", fmtAgo(NOW - 5 * 60 * MIN, NOW))
        assertEquals("2d ago", fmtAgo(NOW - 50 * 60 * MIN, NOW))
    }

    @Test
    fun statusIsAlwaysWords() {
        fun cur(pct: Double) = ProviderStates.succeeded(FetchResult.Success("pro", listOf(Window("5h", pct)), NOW), NOW)
        assertEquals("", statusText(cur(10.0), t, NOW))
        assertEquals("\u25B2 Nearing limit", statusText(cur(85.0), t, NOW))
        assertEquals("\u25A0 Critical", statusText(cur(99.0), t, NOW))
        assertEquals("Loading...", statusText(ProviderState(Status.LOADING), t, NOW))
        assertEquals("", statusText(ProviderStates.initial(), t, NOW))
        val noData = ProviderStates.failed(null, ProviderError(ErrorCode.OFFLINE, "Offline"), NOW)
        assertEquals("Offline", statusText(noData, t, NOW))
    }

    @Test
    fun staleTextShowsRetryAndAge() {
        val cur = ProviderStates.succeeded(FetchResult.Success("pro", listOf(Window("5h", 40.0)), NOW - 4 * MIN), NOW - 4 * MIN)
        val rl = ProviderStates.failed(cur, ProviderError(ErrorCode.RATE_LIMITED, "Rate limited", retryAt = NOW + 3 * MIN), NOW)
        assertEquals("Stale: Rate limited, retry in 3m - updated 4m ago", statusText(rl, t, NOW))
        val off = ProviderStates.failed(cur, ProviderError(ErrorCode.OFFLINE, "Offline"), NOW)
        assertEquals("Stale: Offline - updated 4m ago", statusText(off, t, NOW))
        val saved = ProviderStates.restored(cur)
        assertEquals("Saved from last run - updated 4m ago, refreshing soon", statusText(saved, t, NOW))
    }
}
