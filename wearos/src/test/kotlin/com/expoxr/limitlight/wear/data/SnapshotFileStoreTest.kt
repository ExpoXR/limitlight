package com.expoxr.limitlight.wear.data

import com.expoxr.limitlight.core.model.FetchResult
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.ProviderStates
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotCodec
import com.expoxr.limitlight.core.model.SnapshotProvider
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.Window
import java.io.File
import java.nio.file.Files
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import org.junit.jupiter.api.Test

class SnapshotFileStoreTest {

    private fun sampleSnapshot(updatedAt: Long, theme: Theme = Theme.DARK) = Snapshot(
        updatedAt = updatedAt,
        theme = theme,
        providers = listOf(
            SnapshotProvider.of(
                ProviderEntry(
                    id = "claude",
                    name = "Claude",
                    color = "#e8855a",
                    state = ProviderStates.succeeded(
                        FetchResult.Success("pro", listOf(Window("5h", 42.0, updatedAt + 3_600_000, session = true))),
                        updatedAt,
                    ),
                ),
            ),
        ),
    )

    @Test
    fun writeAndReadRoundTrip() {
        val dir = Files.createTempDirectory("ll-wear-store").toFile()
        try {
            val store = SnapshotFileStore(dir)
            assertNull(store.read())

            val s = sampleSnapshot(1_000_000L, Theme.LIGHT)
            val saved = assertNotNull(store.writeJson(SnapshotCodec.encode(s)))
            assertEquals(s, saved)
            assertEquals(s, store.read())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun restoresFromBackupWhenPrimaryIsCorrupt() {
        val dir = Files.createTempDirectory("ll-wear-bak").toFile()
        try {
            val store = SnapshotFileStore(dir)
            val first = sampleSnapshot(1_000_000L)
            val second = sampleSnapshot(2_000_000L)
            assertNotNull(store.writeJson(SnapshotCodec.encode(first)))
            assertNotNull(store.writeJson(SnapshotCodec.encode(second)))

            // Simulate power-loss corruption of primary snapshot file.
            File(dir, "snapshot.json").writeText("{corrupt-json")

            val restored = assertNotNull(store.read())
            assertEquals(first, restored)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun rejectsFutureVersionAndOversizedPayloads() {
        val dir = Files.createTempDirectory("ll-wear-reject").toFile()
        try {
            val store = SnapshotFileStore(dir)
            assertNull(store.writeJson("""{"v":2,"updatedAt":10}"""))
            val oversized = """{"v":1,"updatedAt":10,"pad":"${"a".repeat(Snapshot.MAX_BYTES)}"}"""
            assertNull(store.writeJson(oversized))
            assertNull(store.read())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun clearRemovesPrimaryAndBackup() {
        val dir = Files.createTempDirectory("ll-wear-clear").toFile()
        try {
            val store = SnapshotFileStore(dir)
            assertNotNull(store.writeJson(SnapshotCodec.encode(sampleSnapshot(1_000L))))
            assertNotNull(store.writeJson(SnapshotCodec.encode(sampleSnapshot(2_000L))))

            store.clear()
            assertNull(store.read())
        } finally {
            dir.deleteRecursively()
        }
    }
}
