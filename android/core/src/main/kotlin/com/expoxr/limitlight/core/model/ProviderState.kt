package com.expoxr.limitlight.core.model

import java.time.Instant
import java.time.format.DateTimeFormatter
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Port of windows/src/provider-state.js. Pure: no Android, no I/O, the clock is always passed in.
//
//   LOADING   linked, first request pending, no data yet
//   CURRENT   latest request succeeded
//   STALE     latest request failed, previous data kept (error says why)
//   ERROR     latest request failed, no data to show
//   UNLINKED  no key present

@Serializable
enum class Status {
    @SerialName("unlinked") UNLINKED,
    @SerialName("loading") LOADING,
    @SerialName("current") CURRENT,
    @SerialName("stale") STALE,
    @SerialName("error") ERROR,
}

@Serializable
enum class ErrorCode(val wire: String) {
    @SerialName("offline") OFFLINE("offline"),
    @SerialName("unauthorized") UNAUTHORIZED("unauthorized"),
    @SerialName("rate_limited") RATE_LIMITED("rate_limited"),
    @SerialName("invalid_response") INVALID_RESPONSE("invalid_response"),
    @SerialName("not_linked") NOT_LINKED("not_linked"),
    @SerialName("no_data") NO_DATA("no_data"),
    @SerialName("cached") CACHED("cached"),
    @SerialName("unknown") UNKNOWN("unknown");

    companion object {
        /** Unknown wire values normalise to [UNKNOWN], like the Windows adapters do. */
        fun fromWire(s: String?): ErrorCode = entries.firstOrNull { it.wire == s } ?: UNKNOWN
    }
}

@Serializable
data class ProviderError(
    val code: ErrorCode,
    val message: String,
    /** Server hint for the next attempt, relative (from Retry-After). Only kept when positive. */
    val retryAfterMs: Long? = null,
    /** Absolute time (epoch ms) of the next attempt, set by the poller from the backoff. */
    val retryAt: Long? = null,
)

/** pct is 0-100 and may exceed 100; null means the provider reports no percentage. */
@Serializable
data class Window(
    val label: String,
    val pct: Double? = null,
    val resetsAt: Long? = null,
    val note: String? = null,
    /** The short window that drives the collapsed pill, rings and complications. */
    val session: Boolean = false,
)

@Serializable
data class ProviderData(val plan: String? = null, val windows: List<Window> = emptyList())

@Serializable
data class ProviderState(
    val status: Status,
    val data: ProviderData? = null,
    val error: ProviderError? = null,
    val fetchedAt: Long? = null,
    val dataAt: Long? = null,
)

/** What an adapter returns. */
sealed interface FetchResult {
    data class Success(val plan: String?, val windows: List<Window>, val asOf: Long? = null) : FetchResult
    data class Failure(val error: ProviderError) : FetchResult
}

fun failure(code: ErrorCode, message: String, retryAfterMs: Long? = null): FetchResult.Failure =
    FetchResult.Failure(ProviderError(code, message, retryAfterMs?.takeIf { it > 0 }))

object ProviderStates {
    fun initial() = ProviderState(Status.UNLINKED)

    /** Key detected: an unlinked provider starts loading; anything else keeps what it shows. */
    fun linked(prev: ProviderState?): ProviderState =
        if (prev != null && prev.status != Status.UNLINKED) prev else ProviderState(Status.LOADING)

    fun succeeded(r: FetchResult.Success, now: Long) = ProviderState(
        status = Status.CURRENT,
        data = ProviderData(r.plan, r.windows),
        fetchedAt = now,
        dataAt = r.asOf ?: now,
    )

    /** Keeps old data as STALE (with its old data age); without data it is a plain ERROR. */
    fun failed(prev: ProviderState?, error: ProviderError, now: Long): ProviderState =
        if (prev?.data != null) {
            ProviderState(Status.STALE, prev.data, error, now, prev.dataAt)
        } else {
            ProviderState(Status.ERROR, null, error, now, null)
        }

    fun unlink() = initial()

    /** Last good data saved by the previous run: shown at once, marked as saved, until a poll lands. */
    fun restored(saved: ProviderState?): ProviderState =
        if (saved?.data != null) {
            ProviderState(
                Status.STALE,
                saved.data,
                ProviderError(ErrorCode.CACHED, "Saved from last run"),
                saved.fetchedAt,
                saved.dataAt,
            )
        } else {
            initial()
        }

    /** Retry-After is seconds or an HTTP date; anything else (or a past date) means no hint. */
    fun retryAfterMs(header: String?, now: Long): Long? {
        val h = header?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        h.toDoubleOrNull()?.let { s -> return if (s.isFinite() && s > 0) (s * 1000).toLong() else null }
        val t = runCatching { Instant.from(DateTimeFormatter.RFC_1123_DATE_TIME.parse(h)).toEpochMilli() }.getOrNull()
        return t?.takeIf { it > now }?.let { it - now }
    }
}
