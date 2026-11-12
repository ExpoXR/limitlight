package com.expoxr.limitlight.core.model

// Port of the text helpers in windows/renderer/app.js. Status is always words plus a symbol,
// never colour alone.

const val LEVEL_CRIT_TEXT = "■ Critical"
const val LEVEL_WARN_TEXT = "▲ Nearing limit"

/** "<1m", "12m", "2h 05m", "3d 4h". Past times count as "<1m". */
fun fmtDuration(ms: Long): String {
    var m = maxOf(0L, Math.floorDiv(ms + 30_000L, 60_000L))
    if (m < 1) return "<1m"
    val d = m / 1440
    m -= d * 1440
    val h = m / 60
    m -= h * 60
    return when {
        d > 0 -> "${d}d ${h}h"
        h > 0 -> "${h}h ${m.toString().padStart(2, '0')}m"
        else -> "${m}m"
    }
}

/** "resets in 2h 05m" / "resets <1m"; empty when there is no reset time. */
fun fmtReset(resetsAt: Long?, now: Long): String {
    if (resetsAt == null) return ""
    val d = fmtDuration(resetsAt - now)
    return if (d == "<1m") "resets <1m" else "resets in $d"
}

fun fmtAgo(at: Long, now: Long): String {
    val m = maxOf(0L, Math.floorDiv(now - at + 30_000L, 60_000L))
    if (m < 1) return "just now"
    if (m < 60) return "${m}m ago"
    val h = m / 60
    return if (h < 48) "${h}h ago" else "${h / 24}d ago"
}

fun levelText(level: Level): String = when (level) {
    Level.CRIT -> LEVEL_CRIT_TEXT
    Level.WARN -> LEVEL_WARN_TEXT
    Level.NORMAL -> ""
}

/** Header marker under a provider: level when current, otherwise why the data is not fresh. */
fun statusText(s: ProviderState, t: Thresholds, now: Long): String {
    val e = s.error
    val age = s.dataAt?.let { fmtAgo(it, now) } ?: "?"
    return when (s.status) {
        Status.CURRENT -> levelText(s.level(t))
        Status.LOADING -> "Loading..."
        Status.ERROR -> e?.message ?: "Error"
        Status.STALE -> if (e?.code == ErrorCode.CACHED) {
            "Saved from last run - updated $age, refreshing soon"
        } else {
            val retry = e?.retryAt?.takeIf { it > now }
                ?.let { fmtDuration(it - now) }
                ?.let { if (it == "<1m") ", retry <1m" else ", retry in $it" }
                .orEmpty()
            "Stale: ${e?.message ?: "update failed"}$retry - updated $age"
        }
        Status.UNLINKED -> ""
    }
}
