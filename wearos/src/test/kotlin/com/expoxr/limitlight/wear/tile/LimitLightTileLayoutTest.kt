package com.expoxr.limitlight.wear.tile

import com.expoxr.limitlight.core.model.ErrorCode
import com.expoxr.limitlight.core.model.FetchResult
import com.expoxr.limitlight.core.model.ProviderData
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.ProviderError
import com.expoxr.limitlight.core.model.ProviderState
import com.expoxr.limitlight.core.model.ProviderStates
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotProvider
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.Window
import kotlin.test.assertNotNull
import org.junit.jupiter.api.Test

class LimitLightTileLayoutTest {

    private val now = 1_700_000_000_000L

    @Test
    fun buildsEmptyTileLayoutWithoutSnapshot() {
        val root = LimitLightTileLayout.buildRoot(
            packageName = "com.expoxr.limitlight",
            snapshot = null,
            nowMs = now,
        )
        assertNotNull(root)
    }

    @Test
    fun buildsDarkAndLightLayoutsWithMultipleRingsAndStaleState() {
        val base = Snapshot(
            updatedAt = now - 120_000L,
            theme = Theme.DARK,
            providers = listOf(
                SnapshotProvider.of(
                    ProviderEntry(
                        "claude",
                        "Claude",
                        "#e8855a",
                        ProviderStates.succeeded(
                            FetchResult.Success("pro", listOf(Window("5h", 84.0, now + 600_000L, session = true))),
                            now,
                        ),
                    ),
                ),
                SnapshotProvider.of(
                    ProviderEntry(
                        "codex",
                        "Codex",
                        "#6ee7b7",
                        ProviderState(
                            status = Status.STALE,
                            data = ProviderData("plus", listOf(Window("5h", 96.0, now + 300_000L, session = true))),
                            error = ProviderError(ErrorCode.OFFLINE, "Offline"),
                            fetchedAt = now,
                            dataAt = now - 600_000L,
                        ),
                    ),
                ),
                SnapshotProvider.of(
                    ProviderEntry(
                        "openrouter",
                        "OpenRouter",
                        "#f472b6",
                        ProviderStates.succeeded(
                            FetchResult.Success("credits", listOf(Window("Credits", 32.0, session = true))),
                            now,
                        ),
                    ),
                ),
            ),
        )

        assertNotNull(LimitLightTileLayout.buildRoot("com.expoxr.limitlight", base, now))
        assertNotNull(
            LimitLightTileLayout.buildRoot(
                packageName = "com.expoxr.limitlight",
                snapshot = base.copy(theme = Theme.LIGHT),
                nowMs = now,
                refreshHint = "Syncing...",
            ),
        )
    }

    @Test
    fun buildsLayoutWhenSecondaryWindowIsHighestRisk() {
        val snap = Snapshot(
            updatedAt = now - 60_000L,
            theme = Theme.DARK,
            providers = listOf(
                SnapshotProvider.of(
                    ProviderEntry(
                        "claude",
                        "Claude",
                        "#e8855a",
                        ProviderStates.succeeded(
                            FetchResult.Success(
                                plan = "pro",
                                windows = listOf(
                                    Window("5h", 30.0, now + 600_000L, session = true),
                                    Window("Week", 96.0, now + 86_400_000L, session = false),
                                ),
                            ),
                            now,
                        ),
                    ),
                ),
            ),
        )

        val root = LimitLightTileLayout.buildRoot("com.expoxr.limitlight", snap, now)
        assertNotNull(root)
    }
}
