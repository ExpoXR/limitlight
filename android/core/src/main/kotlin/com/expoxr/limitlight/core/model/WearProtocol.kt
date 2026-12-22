package com.expoxr.limitlight.core.model

import kotlin.math.roundToInt

/**
 * Shared Wearable Data Layer contract between the phone (`:app`) and Wear OS (`:wear`) modules.
 * Keeping paths, keys, capabilities, and pure watch projections in `:core` guarantees both ends
 * agree on the wire format and lets all watch display logic be unit-tested in plain JVM JUnit.
 */
object WearProtocol {
    /** DataItem path carrying the secret-free [Snapshot] JSON (PLAN.md M3). */
    const val SNAPSHOT_PATH = "/limitlight/snapshot"

    /** DataMap key for the encoded [Snapshot] JSON string (readers also accept raw DataItem bytes). */
    const val SNAPSHOT_JSON_KEY = "json"

    /** MessageClient path sent by the watch to ask the phone for an immediate refresh. */
    const val REFRESH_PATH = "/limitlight/refresh"

    /** Capability advertised by the phone app (`res/values/wear.xml`) for node discovery. */
    const val CAPABILITY_PHONE = "limitlight_phone"

    /** Capability advertised by the watch app (`res/values/wear.xml`). */
    const val CAPABILITY_WATCH = "limitlight_watch"
}

/**
 * Parses a `#rrggbb` or `#aarrggbb` hex colour string into a 32-bit ARGB [Long] without depending
 * on Android's `Color.parseColor`. Returns [fallbackArgb] for null or malformed values.
 */
fun parseHexColor(hex: String?, fallbackArgb: Long): Long {
    val clean = hex?.trim()?.removePrefix("#") ?: return fallbackArgb
    return when (clean.length) {
        6 -> clean.toLongOrNull(16)?.let { 0xFF000000L or it } ?: fallbackArgb
        8 -> clean.toLongOrNull(16) ?: fallbackArgb
        else -> fallbackArgb
    }
}

/** One provider slot prepared for the concentric-ring hero or ProtoLayout Tile arcs. */
data class RingSlot(
    val id: String,
    val name: String,
    val colorHex: String,
    val pct: Double?,
    val level: Level,
    val status: Status,
    val resetsAt: Long?,
    val isStale: Boolean,
)

/**
 * Picks up to [maxRings] providers to display as concentric rings (watch home & Tile).
 * Providers that have data come first (preserving the user's configured order from the snapshot),
 * followed by loading/error providers if fewer than [maxRings] have data.
 */
fun selectTileRings(snapshot: Snapshot, maxRings: Int = 3): List<RingSlot> {
    if (maxRings <= 0) return emptyList()
    val thresholds = snapshot.thresholds
    val entries = snapshot.providers
        .map { it.toEntry() }
        .filter { it.state.status != Status.UNLINKED }

    val (withData, withoutData) = entries.partition { it.state.hasData }
    val ordered = (withData + withoutData).take(maxRings)

    return ordered.map { entry ->
        val sw = entry.state.sessionWindow
        val pct = sw?.pct
        val level = if (entry.state.hasData) thresholds.level(pct) else Level.NORMAL
        RingSlot(
            id = entry.id,
            name = entry.name,
            colorHex = entry.color,
            pct = pct,
            level = level,
            status = entry.state.status,
            resetsAt = sw?.resetsAt,
            isStale = entry.state.status == Status.STALE,
        )
    }
}

/**
 * Per-complication-slot user choice.
 * - `providerId == null`: automatically track the highest-risk provider's session window.
 * - `providerId != null, windowLabel == null`: track that provider's session window.
 * - `providerId != null, windowLabel != null`: track that exact provider window (falling back to
 *   its session window if the label disappears in a future snapshot).
 */
data class ComplicationSelection(
    val providerId: String? = null,
    val windowLabel: String? = null,
) {
    val isAuto: Boolean get() = providerId.isNullOrBlank()
}

/** Pure, Android-free rendering model for `RANGED_VALUE` and `SHORT_TEXT` complications. */
data class ComplicationModel(
    /** Short primary value, e.g. `"85%"`, `"97%!"`, `"42%*"`, or `"--"`. */
    val shortText: String,
    /** Short title label, e.g. `"Claude"`, `"Claude 5h"`, or `"LimitLight"`. */
    val title: String,
    /** Accessible spoken description including provider, percentage, threshold level, and age. */
    val contentDescription: String,
    /** Clamped 0..100 value for `RANGED_VALUE` progress gauges. */
    val rangedValue: Float,
    val level: Level,
    val isStale: Boolean,
    val hasData: Boolean,
    val colorHex: String?,
)

/**
 * Projects a cached [Snapshot] + per-slot [ComplicationSelection] into displayable complication
 * text and gauge values. Never omits non-colour status cues (`!` for critical, `*` for stale, and
 * full text in [ComplicationModel.contentDescription]).
 */
fun resolveComplicationModel(
    snapshot: Snapshot?,
    selection: ComplicationSelection,
    now: Long,
): ComplicationModel {
    if (snapshot == null) {
        return ComplicationModel(
            shortText = "--",
            title = "LimitLight",
            contentDescription = "LimitLight: no data from phone yet",
            rangedValue = 0f,
            level = Level.NORMAL,
            isStale = false,
            hasData = false,
            colorHex = null,
        )
    }

    val thresholds = snapshot.thresholds
    val entries = snapshot.providers
        .map { it.toEntry() }
        .filter { it.state.status != Status.UNLINKED }

    if (entries.isEmpty()) {
        return ComplicationModel(
            shortText = "--",
            title = "LimitLight",
            contentDescription = "LimitLight: no linked providers on phone",
            rangedValue = 0f,
            level = Level.NORMAL,
            isStale = false,
            hasData = false,
            colorHex = null,
        )
    }

    val chosen: ProviderEntry? = if (selection.isAuto) {
        highestRisk(entries) ?: entries.firstOrNull()
    } else {
        entries.firstOrNull { it.id == selection.providerId }
    }

    if (chosen == null) {
        return ComplicationModel(
            shortText = "--",
            title = "LimitLight",
            contentDescription = "LimitLight: selected provider is not linked",
            rangedValue = 0f,
            level = Level.NORMAL,
            isStale = false,
            hasData = false,
            colorHex = null,
        )
    }

    val state = chosen.state
    val window = if (!selection.windowLabel.isNullOrBlank()) {
        state.windows.firstOrNull { it.label == selection.windowLabel } ?: state.sessionWindow
    } else {
        state.sessionWindow
    }

    val shortTitle = compactTitle(chosen.name, if (selection.windowLabel.isNullOrBlank()) null else window?.label)
    val ageText = state.dataAt?.let { fmtAgo(it, now) } ?: fmtAgo(snapshot.updatedAt, now)

    if (!state.hasData || window?.pct == null) {
        val reason = when (state.status) {
            Status.LOADING -> "loading"
            Status.ERROR -> state.error?.message ?: "error"
            Status.STALE -> "stale, updated $ageText"
            else -> "no data"
        }
        return ComplicationModel(
            shortText = if (state.status == Status.LOADING) "..." else "--",
            title = shortTitle,
            contentDescription = "${chosen.name}: $reason",
            rangedValue = 0f,
            level = Level.NORMAL,
            isStale = state.status == Status.STALE,
            hasData = false,
            colorHex = chosen.color,
        )
    }

    val pct = window.pct
    val rounded = pct.roundToInt()
    val level = thresholds.level(pct)
    val stale = state.status == Status.STALE
    val suffix = when {
        stale -> "*"
        level == Level.CRIT -> "!"
        else -> ""
    }
    val shortText = "$rounded%$suffix"
    val clamped = pct.toFloat().coerceIn(0f, 100f)

    val statusWords = buildList {
        add("${chosen.name} ${window.label}: $rounded%")
        when (level) {
            Level.CRIT -> add("Critical")
            Level.WARN -> add("Nearing limit")
            Level.NORMAL -> Unit
        }
        if (stale) add("Stale, updated $ageText") else add("Updated $ageText")
    }.joinToString(". ")

    return ComplicationModel(
        shortText = shortText,
        title = shortTitle,
        contentDescription = statusWords,
        rangedValue = clamped,
        level = level,
        isStale = stale,
        hasData = true,
        colorHex = chosen.color,
    )
}

private fun compactTitle(providerName: String, windowLabel: String?): String {
    val base = providerName.trim().ifEmpty { "AI" }
    if (windowLabel.isNullOrBlank()) return base.take(12)
    val combined = "$base $windowLabel"
    return if (combined.length <= 12) combined else "${base.take(8)} ${windowLabel.take(3)}".trim()
}
