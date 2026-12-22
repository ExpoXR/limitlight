package com.expoxr.limitlight.data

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

enum class DemoScenario(val label: String) {
    NORMAL("Normal"),
    CRITICAL("Critical"),
    STALE_ERROR("Stale / Err"),
    EMPTY("Empty"),
}

/**
 * Deterministic, secret-free test snapshots built with `:core` models so both Phone and Wear OS
 * (rings, provider list, Tile, and Complications) can be verified end-to-end before provider
 * auth clients arrive.
 */
object SampleSnapshots {
    private const val MIN = 60_000L
    private const val HOUR = 60 * MIN
    private const val DAY = 24 * HOUR

    fun create(
        scenario: DemoScenario,
        theme: Theme = Theme.DARK,
        nowMs: Long = System.currentTimeMillis(),
    ): Snapshot = when (scenario) {
        DemoScenario.NORMAL -> Snapshot(
            updatedAt = nowMs,
            theme = theme,
            providers = listOf(
                current(
                    id = "claude",
                    name = "Claude",
                    color = "#e8855a",
                    plan = "max",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("5h", 46.0, nowMs + 2 * HOUR + 18 * MIN, session = true),
                        Window("Week", 32.0, nowMs + 4 * DAY + 6 * HOUR),
                    ),
                ),
                current(
                    id = "codex",
                    name = "Codex",
                    color = "#6ee7b7",
                    plan = "pro",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("5h", 64.0, nowMs + 3 * HOUR + 5 * MIN, session = true),
                        Window("Week", 51.0, nowMs + 2 * DAY + 11 * HOUR),
                    ),
                ),
                current(
                    id = "copilot",
                    name = "Copilot",
                    color = "#a78bfa",
                    plan = "pro",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("Month", 28.0, nowMs + 14 * DAY, note = "84 / 300 req", session = true),
                    ),
                ),
                current(
                    id = "openrouter",
                    name = "OpenRouter",
                    color = "#f472b6",
                    plan = "credits",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("Credits", 19.0, note = "$16.20 left", session = true),
                    ),
                ),
            ),
        )

        DemoScenario.CRITICAL -> Snapshot(
            updatedAt = nowMs,
            theme = theme,
            providers = listOf(
                current(
                    id = "claude",
                    name = "Claude",
                    color = "#e8855a",
                    plan = "pro",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("5h", 97.0, nowMs + 42 * MIN, session = true),
                        Window("Week", 86.0, nowMs + 1 * DAY + 9 * HOUR),
                    ),
                ),
                current(
                    id = "codex",
                    name = "Codex",
                    color = "#6ee7b7",
                    plan = "plus",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("5h", 84.0, nowMs + 1 * HOUR + 15 * MIN, session = true),
                        Window("Week", 62.0, nowMs + 3 * DAY),
                    ),
                ),
                current(
                    id = "cursor",
                    name = "Cursor",
                    color = "#38bdf8",
                    plan = "pro",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("Month", 55.0, nowMs + 9 * DAY, session = true),
                    ),
                ),
                current(
                    id = "openrouter",
                    name = "OpenRouter",
                    color = "#f472b6",
                    plan = "credits",
                    nowMs = nowMs,
                    windows = listOf(
                        Window("Credits", 41.0, note = "$11.80 left", session = true),
                    ),
                ),
            ),
        )

        DemoScenario.STALE_ERROR -> Snapshot(
            updatedAt = nowMs - 8 * MIN,
            theme = theme,
            providers = listOf(
                SnapshotProvider.of(
                    ProviderEntry(
                        id = "claude",
                        name = "Claude",
                        color = "#e8855a",
                        state = ProviderState(
                            status = Status.STALE,
                            data = ProviderData(
                                plan = "pro",
                                windows = listOf(
                                    Window("5h", 88.0, nowMs + 50 * MIN, session = true),
                                    Window("Week", 71.0, nowMs + 2 * DAY),
                                ),
                            ),
                            error = ProviderError(
                                code = ErrorCode.RATE_LIMITED,
                                message = "Rate limited",
                                retryAt = nowMs + 4 * MIN,
                            ),
                            fetchedAt = nowMs,
                            dataAt = nowMs - 14 * MIN,
                        ),
                    ),
                ),
                current(
                    id = "codex",
                    name = "Codex",
                    color = "#6ee7b7",
                    plan = "plus",
                    nowMs = nowMs - 8 * MIN,
                    windows = listOf(
                        Window("5h", 35.0, nowMs + 3 * HOUR, session = true),
                        Window("Week", 96.0, nowMs + 18 * HOUR),
                    ),
                ),
                SnapshotProvider.of(
                    ProviderEntry(
                        id = "cursor",
                        name = "Cursor",
                        color = "#38bdf8",
                        state = ProviderState(
                            status = Status.ERROR,
                            error = ProviderError(ErrorCode.UNAUTHORIZED, "Sign-in expired"),
                            fetchedAt = nowMs,
                        ),
                    ),
                ),
            ),
        )

        DemoScenario.EMPTY -> Snapshot(
            updatedAt = nowMs,
            theme = theme,
            providers = emptyList(),
        )
    }

    /** Adjusts the primary (session) window percentage of [providerId] by [delta] (clamped 0..100). */
    fun adjustProviderPct(
        snapshot: Snapshot,
        providerId: String,
        delta: Double,
        nowMs: Long = System.currentTimeMillis(),
    ): Snapshot {
        val updatedProviders = snapshot.providers.map { p ->
            if (p.id != providerId || p.windows.isEmpty()) return@map p
            val sessionIndex = p.windows.indexOfFirst { it.session }.takeIf { it >= 0 } ?: 0
            val newWindows = p.windows.mapIndexed { idx, w ->
                if (idx != sessionIndex) w
                else w.copy(pct = ((w.pct ?: 0.0) + delta).coerceIn(0.0, 100.0))
            }
            p.copy(
                status = if (p.status == Status.ERROR || p.status == Status.LOADING) Status.CURRENT else p.status,
                dataAt = nowMs,
                windows = newWindows,
            )
        }
        return snapshot.copy(updatedAt = nowMs, providers = updatedProviders)
    }

    private fun current(
        id: String,
        name: String,
        color: String,
        plan: String?,
        nowMs: Long,
        windows: List<Window>,
    ): SnapshotProvider = SnapshotProvider.of(
        ProviderEntry(
            id = id,
            name = name,
            color = color,
            state = ProviderStates.succeeded(
                FetchResult.Success(plan = plan, windows = windows, asOf = nowMs),
                now = nowMs,
            ),
        ),
    )
}
