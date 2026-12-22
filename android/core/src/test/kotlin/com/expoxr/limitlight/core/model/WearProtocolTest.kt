package com.expoxr.limitlight.core.model

import com.expoxr.limitlight.core.design.ExpoTokens
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class WearProtocolTest {

    private fun entry(
        id: String,
        name: String,
        pct5h: Double?,
        pctWeek: Double? = 25.0,
        status: Status = Status.CURRENT,
        color: String = "#f6a800",
        dataAt: Long? = NOW - 2 * MIN,
    ): SnapshotProvider {
        val state = when (status) {
            Status.CURRENT -> ProviderStates.succeeded(
                FetchResult.Success(
                    plan = "pro",
                    windows = listOf(
                        Window("5h", pct5h, NOW + 60 * MIN, session = true),
                        Window("Week", pctWeek, NOW + 3 * 24 * 60 * MIN),
                    ),
                    asOf = dataAt,
                ),
                NOW,
            )
            Status.STALE -> ProviderState(
                status = Status.STALE,
                data = ProviderData(
                    plan = "pro",
                    windows = listOf(
                        Window("5h", pct5h, NOW + 60 * MIN, session = true),
                        Window("Week", pctWeek, NOW + 3 * 24 * 60 * MIN),
                    ),
                ),
                error = ProviderError(ErrorCode.OFFLINE, "Offline"),
                fetchedAt = NOW,
                dataAt = dataAt,
            )
            Status.LOADING -> ProviderState(Status.LOADING)
            Status.ERROR -> ProviderState(Status.ERROR, error = ProviderError(ErrorCode.UNAUTHORIZED, "Sign in"))
            Status.UNLINKED -> ProviderState(Status.UNLINKED)
        }
        return SnapshotProvider.of(ProviderEntry(id, name, color, state))
    }

    @Test
    fun parseHexColorHandlesValidAndInvalidInputs() {
        val fallback = ExpoTokens.Dark.signature
        assertEquals(0xFFE8855AL, parseHexColor("#e8855a", fallback))
        assertEquals(0xFF6EE7B7L, parseHexColor("6ee7b7", fallback))
        assertEquals(0x80F6A800L, parseHexColor("#80f6a800", fallback))
        assertEquals(fallback, parseHexColor(null, fallback))
        assertEquals(fallback, parseHexColor("#xyz", fallback))
        assertEquals(fallback, parseHexColor("#123", fallback))
    }

    @Test
    fun selectTileRingsCapsAtThreeAndPrioritizesData() {
        val snap = Snapshot(
            updatedAt = NOW,
            providers = listOf(
                entry("err", "Broken", null, status = Status.ERROR),
                entry("claude", "Claude", 82.0, color = "#e8855a"),
                entry("codex", "Codex", 96.0, status = Status.STALE, color = "#6ee7b7"),
                entry("or", "OpenRouter", 40.0, color = "#f472b6"),
                entry("cp", "Copilot", 10.0, color = "#a78bfa"),
            ),
        )

        val rings = selectTileRings(snap, maxRings = 3)
        assertEquals(listOf("claude", "codex", "or"), rings.map { it.id })
        assertEquals(Level.WARN, rings[0].level)
        assertEquals(Level.CRIT, rings[1].level)
        assertTrue(rings[1].isStale)
        assertEquals(Level.NORMAL, rings[2].level)
    }

    @Test
    fun complicationAutoPicksHighestRiskAndMarksCritical() {
        val snap = Snapshot(
            updatedAt = NOW,
            providers = listOf(
                entry("claude", "Claude", 55.0),
                entry("codex", "Codex", 97.4),
            ),
        )

        val m = resolveComplicationModel(snap, ComplicationSelection(), NOW)
        assertTrue(m.hasData)
        assertEquals("97%!", m.shortText)
        assertEquals("Codex", m.title)
        assertEquals(97.4f, m.rangedValue)
        assertEquals(Level.CRIT, m.level)
        assertTrue(m.contentDescription.contains("Critical"))
    }

    @Test
    fun complicationPinnedProviderAndSpecificWindow() {
        val snap = Snapshot(
            updatedAt = NOW,
            providers = listOf(
                entry("claude", "Claude", 40.0, pctWeek = 84.0),
                entry("codex", "Codex", 98.0),
            ),
        )

        val m = resolveComplicationModel(snap, ComplicationSelection("claude", "Week"), NOW)
        assertEquals("84%", m.shortText)
        assertEquals("Claude Week", m.title)
        assertEquals(Level.WARN, m.level)
        assertTrue(m.contentDescription.contains("Nearing limit"))
    }

    @Test
    fun complicationStaleMarksAsteriskAndClampsOverHundred() {
        val snap = Snapshot(
            updatedAt = NOW,
            providers = listOf(
                entry("claude", "Claude", 112.0, status = Status.STALE, dataAt = NOW - 15 * MIN),
            ),
        )

        val m = resolveComplicationModel(snap, ComplicationSelection(), NOW)
        assertTrue(m.isStale)
        assertEquals("112%*", m.shortText)
        assertEquals(100f, m.rangedValue)
        assertTrue(m.contentDescription.contains("Stale"))
        assertTrue(m.contentDescription.contains("15m ago"))
    }

    @Test
    fun complicationHandlesNullAndMissingProvider() {
        val empty = resolveComplicationModel(null, ComplicationSelection(), NOW)
        assertFalse(empty.hasData)
        assertEquals("--", empty.shortText)

        val snap = Snapshot(updatedAt = NOW, providers = listOf(entry("claude", "Claude", 20.0)))
        val missing = resolveComplicationModel(snap, ComplicationSelection("cursor"), NOW)
        assertFalse(missing.hasData)
        assertEquals("--", missing.shortText)
    }
}
