package com.expoxr.limitlight.core.model

import kotlinx.serialization.Serializable

/**
 * Port of windows/src/backoff.js. Per-provider backoff for rate-limited (HTTP 429) endpoints.
 *
 * fail() -> wait 60s, 120s, 240s, 480s, then 600s max; a larger Retry-After extends it (cap 1h).
 * ok()   -> the next poll may go ahead, but the provider stays "calm" for 30 minutes: polls keep at
 *           least twice the wait that worked (floor()), and strikes are kept, so a new 429
 *           escalates instead of starting over.
 *
 * Not thread-safe: the poller owns one instance and calls it from one coroutine.
 */
class Backoff {
    @Serializable
    data class Entry(val until: Long = 0, val strikes: Int = 0, val lastWait: Long = 0, val calmUntil: Long = 0)

    private val state = HashMap<String, Entry>()

    /** Returns the wait in ms that was just applied. */
    fun fail(id: String, retryAfterMs: Long?, now: Long): Long {
        val s = state[id] ?: Entry()
        val strikes = s.strikes + 1
        val exp = if (strikes > 10) MAX_MS else minOf(MAX_MS, MIN_MS shl (strikes - 1))
        val hinted = retryAfterMs?.takeIf { it > 0 }?.let { minOf(it, RETRY_AFTER_CAP_MS) } ?: 0L
        val wait = maxOf(exp, hinted)
        state[id] = Entry(until = now + wait, strikes = strikes, lastWait = wait, calmUntil = 0)
        return wait
    }

    fun ok(id: String, now: Long) {
        val s = state[id] ?: return
        if (s.calmUntil != 0L && now >= s.calmUntil) {
            state.remove(id) // calm period passed cleanly
            return
        }
        state[id] = s.copy(until = 0, calmUntil = if (s.calmUntil == 0L) now + CALM_MS else s.calmUntil)
    }

    /** Forget everything (new key, unlinked). */
    fun reset(id: String) {
        state.remove(id)
    }

    /** ms left before this provider may be polled again (0 = go ahead). */
    fun remaining(id: String, now: Long): Long = state[id]?.let { maxOf(0L, it.until - now) } ?: 0L

    /** Minimum poll spacing while calming down after rate limits (0 = normal interval). */
    fun floor(id: String, now: Long): Long =
        state[id]?.takeIf { it.calmUntil > now }?.let { minOf(MAX_MS, it.lastWait * 2) } ?: 0L

    /** Survive restarts: a restarted app must not hit a rate-limited endpoint straight away. */
    fun snapshot(): Map<String, Entry> = HashMap(state)

    fun restore(snap: Map<String, Entry>?, now: Long) {
        snap?.forEach { (id, s) ->
            if (s.strikes > 0 && (s.until > now || s.calmUntil > now)) state[id] = s
        }
    }

    companion object {
        const val MIN_MS = 60_000L
        const val MAX_MS = 10 * 60_000L
        const val RETRY_AFTER_CAP_MS = 60 * 60_000L
        const val CALM_MS = 30 * 60_000L
    }
}
