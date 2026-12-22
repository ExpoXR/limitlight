package com.expoxr.limitlight.core.model

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertSame

class ProviderStateTest {
    private val ok = FetchResult.Success("pro", listOf(Window("5h", 40.0, session = true)), NOW - 1000)
    private val offline = ProviderError(ErrorCode.OFFLINE, "Offline")

    @Test
    fun firstRefreshFailingIsErrorWithoutData() {
        val s = ProviderStates.failed(ProviderStates.linked(ProviderStates.initial()), offline, NOW)
        assertEquals(Status.ERROR, s.status)
        assertNull(s.data)
        assertEquals(offline, s.error)
    }

    @Test
    fun linkingStartsLoadingAndSuccessDatesFromAsOf() {
        val loading = ProviderStates.linked(ProviderStates.initial())
        assertEquals(Status.LOADING, loading.status)
        val s = ProviderStates.succeeded(ok, NOW)
        assertEquals(Status.CURRENT, s.status)
        assertEquals(NOW - 1000, s.dataAt)
        assertNull(s.error)
        assertSame(s, ProviderStates.linked(s)) // already linked: unchanged
    }

    @Test
    fun successThenOfflineIsStaleKeepingDataAndOldAge() {
        val cur = ProviderStates.succeeded(ok, NOW)
        val s = ProviderStates.failed(cur, offline, NOW + MIN)
        assertEquals(Status.STALE, s.status)
        assertEquals(cur.data, s.data)
        assertEquals(offline, s.error)
        assertEquals(cur.dataAt, s.dataAt)
        assertEquals(NOW + MIN, s.fetchedAt)
    }

    @Test
    fun successAfterStaleClearsTheError() {
        val stale = ProviderStates.failed(ProviderStates.succeeded(ok, NOW), offline, NOW + 1)
        val s = ProviderStates.succeeded(ok.copy(asOf = null), NOW + 2)
        assertEquals(Status.CURRENT, s.status)
        assertNull(s.error)
        assertEquals(NOW + 2, s.dataAt)
        assertEquals(Status.STALE, stale.status)
    }

    @Test
    fun savedDataShowsAtOnceMarkedAsSaved() {
        val saved = ProviderState(
            Status.CURRENT, ProviderData("pro", listOf(Window("5h", 10.0))), null, NOW - MIN, NOW - MIN,
        )
        val s = ProviderStates.restored(saved)
        assertEquals(Status.STALE, s.status)
        assertEquals(ErrorCode.CACHED, s.error?.code)
        assertEquals(Status.CURRENT, ProviderStates.succeeded(ok, NOW).status)
        assertEquals(ProviderStates.initial(), ProviderStates.restored(ProviderState(Status.ERROR)))
        assertEquals(ProviderStates.initial(), ProviderStates.restored(null))
    }

    @Test
    fun unlinkDropsCachedData() {
        assertEquals(ProviderStates.initial(), ProviderStates.unlink())
        assertNull(ProviderStates.unlink().data)
    }

    @Test
    fun failureNormalisesCodesAndKeepsOnlyPositiveHints() {
        assertEquals(ErrorCode.UNKNOWN, ErrorCode.fromWire("weird"))
        assertEquals(ErrorCode.RATE_LIMITED, ErrorCode.fromWire("rate_limited"))
        assertEquals(5000L, failure(ErrorCode.RATE_LIMITED, "RL", 5000).error.retryAfterMs)
        assertNull(failure(ErrorCode.RATE_LIMITED, "RL", 0).error.retryAfterMs)
    }

    @Test
    fun retryAfterParsesSecondsAndHttpDatesOnly() {
        assertEquals(120_000L, ProviderStates.retryAfterMs("120", NOW))
        assertNull(ProviderStates.retryAfterMs("0", NOW))
        assertNull(ProviderStates.retryAfterMs("-5", NOW))
        assertNull(ProviderStates.retryAfterMs(null, NOW))
        assertNull(ProviderStates.retryAfterMs("soon", NOW))
        // 2026-11-06 12:02:00 GMT is a Friday, two minutes after NOW
        assertEquals(120_000L, ProviderStates.retryAfterMs("Fri, 06 Nov 2026 12:02:00 GMT", NOW))
        assertNull(ProviderStates.retryAfterMs("Fri, 06 Nov 2026 11:00:00 GMT", NOW)) // past
    }
}
