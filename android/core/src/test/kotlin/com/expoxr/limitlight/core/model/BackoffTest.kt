package com.expoxr.limitlight.core.model

import kotlin.test.Test
import kotlin.test.assertEquals

class BackoffTest {
    private val b = Backoff()

    @Test
    fun doublesFrom60sAndCapsAt600s() {
        val waits = (1..6).map { b.fail("seq", null, 0) }
        assertEquals(listOf(60_000L, 120_000, 240_000, 480_000, 600_000, 600_000), waits)
        repeat(60) { b.fail("many", null, 0) } // no overflow
        assertEquals(600_000L, b.fail("many", null, 0))
    }

    @Test
    fun longerRetryAfterWinsCappedAtOneHour() {
        assertEquals(15 * MIN, b.fail("ra", 15 * MIN, 0))
        assertEquals(60 * MIN, b.fail("ra2", 5 * 60 * MIN, 0))
        assertEquals(MIN, b.fail("ra3", -5, 0)) // invalid hint ignored
    }

    @Test
    fun remainingCountsDownAndOkLetsTheNextPollGo() {
        b.fail("rem", null, 1000)
        assertEquals(30_000L, b.remaining("rem", 31_000))
        assertEquals(0L, b.remaining("rem", 999_999))
        b.ok("rem", 61_000)
        assertEquals(0L, b.remaining("rem", 61_000))
    }

    @Test
    fun afterRecoveringPollsStayAtTwiceTheWorkingWaitFor30Minutes() {
        b.fail("calm", null, 0)
        b.ok("calm", 60_000)
        assertEquals(120_000L, b.floor("calm", 61_000))
        assertEquals(0L, b.floor("calm", 60_000 + Backoff.CALM_MS + 1))
    }

    @Test
    fun a429DuringCalmEscalatesInsteadOfStartingOver() {
        b.fail("esc", null, 0)
        b.ok("esc", 60_000)
        assertEquals(120_000L, b.fail("esc", null, 200_000))
        b.ok("esc", 320_000)
        assertEquals(240_000L, b.floor("esc", 330_000))
    }

    @Test
    fun cleanCalmPeriodForgetsStrikesAndResetForgetsAtOnce() {
        b.fail("clean", null, 0)
        b.ok("clean", 60_000)
        b.ok("clean", 60_000 + Backoff.CALM_MS)
        assertEquals(MIN, b.fail("clean", null, 9_000_000_000))
        b.reset("clean")
        assertEquals(0L, b.remaining("clean", 9_000_000_000))
        assertEquals(0L, b.floor("clean", 9_000_000_000))
        b.ok("never-failed", 0) // no-op
        assertEquals(0L, b.floor("never-failed", 0))
    }

    @Test
    fun snapshotRestoreCarriesActiveBackoffAndDropsExpired() {
        b.fail("keep", null, 1000) // until 61_000
        b.fail("old", null, 0)
        val snap = b.snapshot()
        val fresh = Backoff()
        fresh.restore(snap, 30_000)
        assertEquals(31_000L, fresh.remaining("keep", 30_000))
        val later = Backoff()
        later.restore(snap, 9_000_000_000)
        assertEquals(0L, later.remaining("keep", 9_000_000_000))
        later.restore(mapOf("bad" to Backoff.Entry(strikes = 0)), 0) // ignored
        assertEquals(0L, later.floor("bad", 0))
    }
}
