package com.expoxr.limitlight.core.model

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SnapshotTest {
    private fun entry(i: Int) = ProviderEntry(
        "p$i", "Provider $i", "#f472b6",
        ProviderStates.succeeded(
            FetchResult.Success("pro", listOf(Window("5h", 40.0 + i, NOW + 60 * MIN, session = true), Window("Week", 10.0, NOW + 3000 * MIN, "note")), NOW - MIN),
            NOW,
        ),
    )

    private fun snapshot(n: Int) = Snapshot(
        updatedAt = NOW,
        theme = Theme.LIGHT,
        warnPct = 70,
        critPct = 90,
        providers = (1..n).map { SnapshotProvider.of(entry(it)) },
    )

    @Test
    fun roundTripKeepsEntriesAndSettings() {
        val s = snapshot(3)
        val back = assertNotNull(SnapshotCodec.decode(SnapshotCodec.encode(s)))
        assertEquals(s, back)
        assertEquals(Thresholds(70, 90), back.thresholds)
        // fetchedAt is not sent to the watch; it only needs the data age, so it comes back as dataAt.
        val sent = entry(2)
        assertEquals(sent.copy(state = sent.state.copy(fetchedAt = sent.state.dataAt)), back.providers[1].toEntry())
    }

    @Test
    fun fullSnapshotStaysFarBelowTheDataItemLimit() {
        val text = SnapshotCodec.encode(snapshot(12))
        assertTrue(text.toByteArray().size < Snapshot.MAX_BYTES / 4, "size ${text.length}")
    }

    @Test
    fun wireFormatUsesPlanKeysAndNoSecrets() {
        val text = SnapshotCodec.encode(snapshot(1))
        for (k in listOf("\"v\":1", "\"updatedAt\"", "\"theme\":\"light\"", "\"warnPct\":70", "\"status\":\"current\"", "\"session\":true", "\"resetsAt\"")) {
            assertTrue(text.contains(k), "missing $k in $text")
        }
        assertFalse(Regex("key|token|secret|password", RegexOption.IGNORE_CASE).containsMatchIn(text))
    }

    @Test
    fun readerIgnoresUnknownKeysAndUnknownStatus() {
        val text = """{"v":1,"updatedAt":5,"future":{"x":1},"providers":[
            {"id":"a","name":"A","color":"#fff","status":"brand_new","extra":true,"windows":[{"label":"5h","pct":1,"unit":"x"}]}]}"""
        val s = assertNotNull(SnapshotCodec.decode(text))
        assertEquals(Status.ERROR, s.providers[0].status)
        assertEquals(Theme.DARK, s.theme)
        assertEquals(Thresholds(), s.thresholds)
    }

    @Test
    fun readerRefusesNewerVersionsAndGarbage() {
        assertNull(SnapshotCodec.decode("""{"v":2,"updatedAt":5}"""))
        assertNull(SnapshotCodec.decode("""{"v":0,"updatedAt":5}"""))
        assertNull(SnapshotCodec.decode("not json"))
        assertNull(SnapshotCodec.decode("""{"v":1}""")) // updatedAt is required
    }
}
