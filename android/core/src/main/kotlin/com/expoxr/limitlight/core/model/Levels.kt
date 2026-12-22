package com.expoxr.limitlight.core.model

enum class Level { NORMAL, WARN, CRIT }

/**
 * Warn/crit thresholds (windows/src/settings.js): each 1-100 and warn < crit, otherwise both
 * fall back to the defaults 80/95.
 */
data class Thresholds(val warn: Int = DEFAULT_WARN, val crit: Int = DEFAULT_CRIT) {
    fun level(pct: Double?): Level = when {
        pct == null -> Level.NORMAL
        pct >= crit -> Level.CRIT
        pct >= warn -> Level.WARN
        else -> Level.NORMAL
    }

    companion object {
        const val DEFAULT_WARN = 80
        const val DEFAULT_CRIT = 95

        fun sanitized(warn: Int, crit: Int): Thresholds =
            if (warn in 1..100 && crit in 1..100 && warn < crit) Thresholds(warn, crit) else Thresholds()
    }
}

/** One provider as the pill, widgets and watch show it. [color] is `#rrggbb`. */
data class ProviderEntry(val id: String, val name: String, val color: String, val state: ProviderState)

val ProviderState.hasData: Boolean get() = status == Status.CURRENT || status == Status.STALE

val ProviderState.windows: List<Window> get() = data?.windows.orEmpty()

/** The session window, or the first one when none is marked (collapsed pill, ring, complication). */
val ProviderState.sessionWindow: Window? get() = windows.firstOrNull { it.session } ?: windows.firstOrNull()

/** Highest percentage over all windows, or null when there is none. */
val ProviderState.worstPct: Double? get() = windows.mapNotNull { it.pct }.maxOrNull()

fun ProviderState.level(t: Thresholds): Level = t.level(worstPct)

/**
 * Providers with data first, by worst percentage descending (stable for ties); the rest keep
 * their order. Windows has no such sort, this is new for the Android "highest risk" widget.
 */
fun riskOrder(entries: List<ProviderEntry>): List<ProviderEntry> {
    val (withData, rest) = entries.partition { it.state.hasData }
    return withData.sortedByDescending { it.state.worstPct ?: -1.0 } + rest
}

fun highestRisk(entries: List<ProviderEntry>): ProviderEntry? = riskOrder(entries).firstOrNull { it.state.hasData }
