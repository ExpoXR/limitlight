package com.expoxr.limitlight.data

import com.expoxr.limitlight.core.model.ComplicationSelection
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotCodec
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.resolveComplicationModel
import com.expoxr.limitlight.core.model.selectTileRings
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.Test

class SampleSnapshotsTest {
    private val now = 1_700_000_000_000L

    @Test
    fun allScenariosRoundTripUnderMaxBytes() {
        for (scenario in DemoScenario.entries) {
            for (theme in Theme.entries) {
                val snap = SampleSnapshots.create(scenario, theme, now)
                val encoded = SnapshotCodec.encode(snap)
                val bytes = encoded.toByteArray(Charsets.UTF_8).size
                assertTrue(bytes <= Snapshot.MAX_BYTES, "$scenario/$theme exceeded MAX_BYTES ($bytes)")
                val decoded = SnapshotCodec.decode(encoded)
                assertNotNull(decoded, "Failed to decode $scenario/$theme")
                assertEquals(snap, decoded)
            }
        }
    }

    @Test
    fun criticalScenarioProducesCriticalWatchRingAndComplication() {
        val snap = SampleSnapshots.create(DemoScenario.CRITICAL, Theme.DARK, now)
        val rings = selectTileRings(snap, maxRings = 3)
        assertEquals(3, rings.size)
        assertEquals(Level.CRIT, rings.first().level)

        val comp = resolveComplicationModel(snap, ComplicationSelection(), now)
        assertEquals("97%!", comp.shortText)
        assertEquals(Level.CRIT, comp.level)
    }

    @Test
    fun adjustProviderPctClampsBetweenZeroAndHundred() {
        val base = SampleSnapshots.create(DemoScenario.NORMAL, Theme.DARK, now)
        val bumped = SampleSnapshots.adjustProviderPct(base, "claude", 80.0, now + 1000L)
        assertEquals(100.0, bumped.providers.first { it.id == "claude" }.windows.first().pct)

        val lowered = SampleSnapshots.adjustProviderPct(base, "claude", -200.0, now + 2000L)
        assertEquals(0.0, lowered.providers.first { it.id == "claude" }.windows.first().pct)
    }
}
