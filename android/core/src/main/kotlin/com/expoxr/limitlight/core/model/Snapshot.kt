package com.expoxr.limitlight.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * What the phone sends to the watch as the DataItem `/limitlight/snapshot` (PLAN.md M3).
 * It never contains secrets: no keys, no tokens, no account identifiers.
 *
 * Compatibility rule (same as the licensing entitlements note in the root CLAUDE.md): a reader
 * ignores keys it does not know and refuses a [v] higher than it supports, so the phone can add
 * fields without breaking watches that have not updated yet.
 */
@Serializable
enum class Theme {
    @SerialName("dark") DARK,
    @SerialName("light") LIGHT,
}

/** The pill look, `#rrggbb` colours. Values come from the Settings model (V3). */
@Serializable
data class SnapshotStyle(
    val glassColor: String = "#1c1c20",
    val glassAlpha: Double = 0.55,
    val rim: String = "#ffffff",
)

@Serializable
data class SnapshotProvider(
    val id: String,
    val name: String,
    val color: String,
    // An unknown future status decodes as ERROR instead of failing the whole snapshot.
    val status: Status = Status.ERROR,
    val dataAt: Long? = null,
    val plan: String? = null,
    val error: ProviderError? = null,
    val windows: List<Window> = emptyList(),
) {
    /** Rebuilds the entry for rendering; the watch only knows the data age, so fetchedAt = dataAt. */
    fun toEntry() = ProviderEntry(
        id, name, color,
        ProviderState(
            status = status,
            data = if (windows.isEmpty() && plan == null) null else ProviderData(plan, windows),
            error = error,
            fetchedAt = dataAt,
            dataAt = dataAt,
        ),
    )

    companion object {
        fun of(e: ProviderEntry) = SnapshotProvider(
            id = e.id,
            name = e.name,
            color = e.color,
            status = e.state.status,
            dataAt = e.state.dataAt,
            plan = e.state.data?.plan,
            error = e.state.error,
            windows = e.state.windows,
        )
    }
}

@Serializable
data class Snapshot(
    val v: Int = VERSION,
    val updatedAt: Long,
    val theme: Theme = Theme.DARK,
    val warnPct: Int = Thresholds.DEFAULT_WARN,
    val critPct: Int = Thresholds.DEFAULT_CRIT,
    val style: SnapshotStyle = SnapshotStyle(),
    val providers: List<SnapshotProvider> = emptyList(),
) {
    val thresholds: Thresholds get() = Thresholds.sanitized(warnPct, critPct)

    companion object {
        const val VERSION = 1
        /** DataItems are limited to 100 KB; stay well below. */
        const val MAX_BYTES = 90_000
    }
}

object SnapshotCodec {
    private val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        explicitNulls = false
        encodeDefaults = true
    }

    fun encode(s: Snapshot): String = json.encodeToString(Snapshot.serializer(), s)

    /** Null for corrupt text or a snapshot version this build does not understand. */
    fun decode(text: String): Snapshot? {
        val s = runCatching { json.decodeFromString(Snapshot.serializer(), text) }.getOrNull() ?: return null
        return s.takeIf { it.v in 1..Snapshot.VERSION }
    }
}
