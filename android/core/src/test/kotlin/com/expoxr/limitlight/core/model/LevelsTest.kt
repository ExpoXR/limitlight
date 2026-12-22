package com.expoxr.limitlight.core.model

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class LevelsTest {
    private fun entry(id: String, status: Status, vararg pct: Double?) = ProviderEntry(
        id, id, "#ffffff",
        ProviderState(
            status,
            if (status == Status.CURRENT || status == Status.STALE) {
                ProviderData(null, pct.mapIndexed { i, p -> Window("w$i", p) })
            } else {
                null
            },
        ),
    )

    @Test
    fun levelsUseWarn80AndCrit95ByDefault() {
        val t = Thresholds()
        assertEquals(Level.NORMAL, t.level(79.9))
        assertEquals(Level.WARN, t.level(80.0))
        assertEquals(Level.WARN, t.level(94.9))
        assertEquals(Level.CRIT, t.level(95.0))
        assertEquals(Level.CRIT, t.level(140.0)) // over 100 is still critical
        assertEquals(Level.NORMAL, t.level(null))
    }

    @Test
    fun invalidThresholdsFallBackToDefaultsTogether() {
        assertEquals(Thresholds(60, 90), Thresholds.sanitized(60, 90))
        assertEquals(Thresholds(), Thresholds.sanitized(90, 60)) // warn must be below crit
        assertEquals(Thresholds(), Thresholds.sanitized(0, 90))
        assertEquals(Thresholds(), Thresholds.sanitized(50, 101))
        assertEquals(Thresholds(), Thresholds.sanitized(70, 70))
    }

    @Test
    fun sessionWindowFallsBackToFirst() {
        val s = ProviderState(
            Status.CURRENT, ProviderData(null, listOf(Window("Week", 10.0), Window("5h", 50.0, session = true))),
        )
        assertEquals("5h", s.sessionWindow?.label)
        val n = ProviderState(Status.CURRENT, ProviderData(null, listOf(Window("Month", 3.0))))
        assertEquals("Month", n.sessionWindow?.label)
        assertNull(ProviderStates.initial().sessionWindow)
    }

    @Test
    fun riskOrderPutsWorstFirstAndNoDataLast() {
        val list = listOf(
            entry("loading", Status.LOADING),
            entry("low", Status.CURRENT, 10.0),
            entry("high", Status.STALE, 20.0, 97.0),
            entry("mid", Status.CURRENT, 50.0, null),
            entry("nopct", Status.CURRENT, null),
            entry("err", Status.ERROR),
        )
        assertEquals(listOf("high", "mid", "low", "nopct", "loading", "err"), riskOrder(list).map { it.id })
        assertEquals("high", highestRisk(list)?.id)
        assertNull(highestRisk(listOf(entry("e", Status.ERROR), entry("l", Status.LOADING))))
    }
}
