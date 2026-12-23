package com.expoxr.limitlight.core.model

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Base64
import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * Pure Kotlin/JVM parsers and credential helpers ported from `windows/src/claude.js`,
 * `windows/src/codex.js`, and `windows/src/providers/`. Tested directly against `../fixtures/`.
 */
object ProviderParsers {
    private val json = Json { ignoreUnknownKeys = true }

    val OPENROUTER_KEY_REGEX = Regex("^sk-or-v1-[A-Za-z0-9]{20,200}$")
    val GITHUB_TOKEN_REGEX = Regex("^(gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$")

    data class ClaudeCredential(
        val accessToken: String,
        val subscriptionType: String? = null,
        val expiresAt: Long? = null,
    )

    data class CodexCredential(
        val accessToken: String,
        val refreshToken: String? = null,
        val accountId: String? = null,
    )

    data class CursorCredential(
        val userId: String,
        val accessToken: String,
    )

    data class GeminiCredential(
        val accessToken: String,
        val expiryDate: Long? = null,
    )

    /** Accepts either raw `sk-ant-...` access token or full `~/.claude/.credentials.json`. */
    fun extractClaudeCredential(raw: String): ClaudeCredential? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("{")) {
            val root = runCatching { json.parseToJsonElement(trimmed).jsonObject }.getOrNull() ?: return null
            val oauth = root["claudeAiOauth"]?.asObjOrNull() ?: root
            val token = oauth["accessToken"]?.asStringOrNull()?.trim()
                ?: oauth["access_token"]?.asStringOrNull()?.trim()
                ?: return null
            if (token.isEmpty()) return null
            return ClaudeCredential(
                accessToken = token,
                subscriptionType = oauth["subscriptionType"]?.asStringOrNull(),
                expiresAt = oauth["expiresAt"]?.asLongOrNull(),
            )
        }
        val clean = trimmed.removePrefix("Bearer ").trim()
        return clean.takeIf { it.length >= 16 && !it.contains('\n') && !it.contains(' ') }
            ?.let { ClaudeCredential(accessToken = it) }
    }

    /** Accepts either raw JWT access token or full `~/.codex/auth.json`. */
    fun extractCodexCredential(raw: String): CodexCredential? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("{")) {
            val root = runCatching { json.parseToJsonElement(trimmed).jsonObject }.getOrNull() ?: return null
            val tokens = root["tokens"]?.asObjOrNull() ?: root
            val access = tokens["access_token"]?.asStringOrNull()?.trim()
                ?: tokens["accessToken"]?.asStringOrNull()?.trim()
                ?: return null
            if (access.isEmpty()) return null
            return CodexCredential(
                accessToken = access,
                refreshToken = tokens["refresh_token"]?.asStringOrNull()?.trim()?.takeIf { it.isNotEmpty() },
                accountId = tokens["account_id"]?.asStringOrNull()?.trim()?.takeIf { it.isNotEmpty() },
            )
        }
        val clean = trimmed.removePrefix("Bearer ").trim()
        return clean.takeIf { it.length >= 20 && !it.contains('\n') && !it.contains(' ') }
            ?.let { CodexCredential(accessToken = it) }
    }

    /**
     * Accepts a Cursor JWT access token (`eyJ...`), a `WorkosCursorSessionToken=...` cookie,
     * or a `<userId>::<jwt>` / `<userId>%3A%3A<jwt>` pair.
     */
    fun extractCursorCredential(raw: String): CursorCredential? {
        var trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("WorkosCursorSessionToken=", ignoreCase = true)) {
            trimmed = trimmed.substringAfter("=").substringBefore(";").trim()
        }
        val pair = when {
            "%3A%3A" in trimmed -> trimmed.split("%3A%3A", limit = 2)
            "%3a%3a" in trimmed -> trimmed.split("%3a%3a", limit = 2)
            "::" in trimmed -> trimmed.split("::", limit = 2)
            else -> null
        }
        if (pair != null && pair.size == 2 && pair[0].isNotBlank() && pair[1].isNotBlank()) {
            return CursorCredential(userId = pair[0].trim(), accessToken = pair[1].trim())
        }
        val uid = extractJwtSubUserId(trimmed) ?: return null
        return CursorCredential(userId = uid, accessToken = trimmed)
    }

    /** Accepts either a Google OAuth token (`ya29....`) or `~/.gemini/oauth_creds.json`. */
    fun extractGeminiCredential(raw: String): GeminiCredential? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("{")) {
            val root = runCatching { json.parseToJsonElement(trimmed).jsonObject }.getOrNull() ?: return null
            val token = root["access_token"]?.asStringOrNull()?.trim()
                ?: root["accessToken"]?.asStringOrNull()?.trim()
                ?: return null
            if (token.isEmpty()) return null
            return GeminiCredential(
                accessToken = token,
                expiryDate = root["expiry_date"]?.asLongOrNull(),
            )
        }
        val clean = trimmed.removePrefix("Bearer ").trim()
        return clean.takeIf { it.length >= 16 && !it.contains('\n') && !it.contains(' ') }
            ?.let { GeminiCredential(accessToken = it) }
    }

    fun extractJwtSubUserId(jwt: String): String? {
        val payload = decodeJwtPayload(jwt) ?: return null
        val sub = payload["sub"]?.asStringOrNull()?.takeIf { it.isNotBlank() } ?: return null
        return if ('|' in sub) sub.substringAfter('|').takeIf { it.isNotBlank() } else sub
    }

    fun extractJwtExpMs(jwt: String): Long? {
        val payload = decodeJwtPayload(jwt) ?: return null
        val exp = payload["exp"]?.asLongOrNull() ?: return null
        return exp * 1000L
    }

    private fun decodeJwtPayload(jwt: String): JsonObject? {
        val parts = jwt.split('.')
        if (parts.size < 2) return null
        return runCatching {
            val decoded = String(Base64.getUrlDecoder().decode(parts[1]), Charsets.UTF_8)
            json.parseToJsonElement(decoded).jsonObject
        }.getOrNull()
    }

    // ---------- Provider Response Parsers ----------

    /** Parses `https://api.anthropic.com/api/oauth/usage` JSON body. */
    fun parseClaudeUsage(body: String, plan: String? = null, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        fun win(label: String, key: String, session: Boolean): Window? {
            val w = obj[key]?.asObjOrNull() ?: return null
            val pct = w["utilization"]?.asDoubleOrNull() ?: return null
            val resetsAt = w["resets_at"]?.asStringOrNull()?.let(::parseIsoTimeMs)
            return Window(label = label, pct = pct, resetsAt = resetsAt, session = session)
        }
        val windows = listOfNotNull(
            win("5h", "five_hour", session = true),
            win("Week", "seven_day", session = false),
        )
        if (windows.isEmpty()) return failure(ErrorCode.INVALID_RESPONSE, "No usage data")
        return FetchResult.Success(plan = plan?.takeIf { it.isNotBlank() }, windows = windows, asOf = now)
    }

    /** Parses `https://chatgpt.com/backend-api/wham/usage` JSON body. */
    fun parseCodexCloudUsage(body: String, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val rl = obj["rate_limit"]?.asObjOrNull() ?: obj["rateLimit"]?.asObjOrNull()
            ?: return failure(ErrorCode.INVALID_RESPONSE, "No usage data")

        fun cloudWin(w: JsonObject?): Window? {
            if (w == null) return null
            val pct = w["used_percent"]?.asDoubleOrNull()
                ?: w["usedPercent"]?.asDoubleOrNull()
                ?: return null
            val secs = w["limit_window_seconds"]?.asLongOrNull()
                ?: w["limitWindowSeconds"]?.asLongOrNull()
            val at = w["reset_at"]?.asLongOrNull()
                ?: w["resetAt"]?.asLongOrNull()
            val after = w["reset_after_seconds"]?.asLongOrNull()
                ?: w["resetAfterSeconds"]?.asLongOrNull()
            val isSession = !(secs != null && secs > 36_000L)
            val resetsAt = when {
                at != null && at > 0L -> at * 1000L
                after != null -> now + after * 1000L
                else -> null
            }
            return Window(
                label = if (isSession) "5h" else "Week",
                pct = pct,
                resetsAt = resetsAt,
                session = isSession,
            )
        }

        val primary = cloudWin(rl["primary_window"]?.asObjOrNull() ?: rl["primaryWindow"]?.asObjOrNull())
        val secondary = cloudWin(rl["secondary_window"]?.asObjOrNull() ?: rl["secondaryWindow"]?.asObjOrNull())
        val windows = listOfNotNull(primary, secondary)
        if (windows.isEmpty()) return failure(ErrorCode.INVALID_RESPONSE, "No usage data")
        val plan = obj["plan_type"]?.asStringOrNull() ?: obj["planType"]?.asStringOrNull()
        return FetchResult.Success(plan = plan, windows = windows, asOf = now)
    }

    /** Parses `https://api.github.com/copilot_internal/user` JSON body. */
    fun parseCopilotUsage(body: String, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val snapshots = obj["quota_snapshots"]?.asObjOrNull()
        val q = snapshots?.get("premium_interactions")?.asObjOrNull()
            ?: return failure(ErrorCode.INVALID_RESPONSE, "No quota data")

        val reset = obj["quota_reset_date"]?.asStringOrNull()?.let(::parseIsoTimeMs)
        val unlimited = q["unlimited"]?.asBooleanOrNull() == true
        val percentRemaining = q["percent_remaining"]?.asDoubleOrNull()
        val entitlement = q["entitlement"]?.asDoubleOrNull()
        val remaining = q["remaining"]?.asDoubleOrNull()

        val pct = when {
            unlimited -> 0.0
            percentRemaining != null -> 100.0 - percentRemaining
            entitlement != null && entitlement > 0.0 && remaining != null ->
                ((entitlement - remaining) / entitlement) * 100.0
            else -> 0.0
        }
        val note = when {
            unlimited -> "Unlimited"
            entitlement != null && entitlement > 0.0 && remaining != null -> {
                val used = maxOf(0L, (entitlement - remaining).toLong())
                "$used of ${entitlement.toLong()} requests"
            }
            else -> null
        }
        val plan = obj["copilot_plan"]?.asStringOrNull()
        return FetchResult.Success(
            plan = plan,
            windows = listOf(Window(label = "Month", pct = pct, resetsAt = reset, note = note, session = true)),
            asOf = now,
        )
    }

    /** Parses `https://cursor.com/api/usage-summary` JSON body. */
    fun parseCursorUsage(body: String, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val planObj = obj["individualUsage"]?.asObjOrNull()?.get("plan")?.asObjOrNull()
            ?: return failure(ErrorCode.INVALID_RESPONSE, "No usage data")

        val totalPct = planObj["totalPercentUsed"]?.asDoubleOrNull()
        val used = planObj["used"]?.asDoubleOrNull()
        val limit = planObj["limit"]?.asDoubleOrNull()
        val pct = when {
            totalPct != null -> totalPct
            limit != null && limit > 0.0 && used != null -> (used / limit) * 100.0
            else -> 0.0
        }
        val resetsAt = obj["billingCycleEnd"]?.asStringOrNull()?.let(::parseIsoTimeMs)
        val membership = obj["membershipType"]?.asStringOrNull()
        return FetchResult.Success(
            plan = membership,
            windows = listOf(Window(label = "Month", pct = pct, resetsAt = resetsAt, session = true)),
            asOf = now,
        )
    }

    /** Parses `https://openrouter.ai/api/v1/credits` JSON body. */
    fun parseOpenRouterCredits(body: String, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val d = obj["data"]?.asObjOrNull() ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val total = d["total_credits"]?.asDoubleOrNull() ?: 0.0
        val used = d["total_usage"]?.asDoubleOrNull() ?: 0.0
        val pct = if (total > 0.0) (used / total) * 100.0 else 0.0
        return FetchResult.Success(
            plan = "credits",
            windows = listOf(
                Window(
                    label = "Credits",
                    pct = pct,
                    note = "${fmtMoney(used)} of ${fmtMoney(total)}",
                    session = true,
                ),
            ),
            asOf = now,
        )
    }

    /** Parses `https://openrouter.ai/api/v1/key` JSON body. */
    fun parseOpenRouterKey(body: String, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val d = obj["data"]?.asObjOrNull() ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val used = d["usage"]?.asDoubleOrNull() ?: 0.0
        val limit = d["limit"]?.asDoubleOrNull()
        val freeTier = d["is_free_tier"]?.asBooleanOrNull() == true
        val pct = if (limit != null && limit > 0.0) (used / limit) * 100.0 else null
        val note = if (limit != null && limit > 0.0) {
            "${fmtMoney(used)} of ${fmtMoney(limit)}"
        } else {
            "${fmtMoney(used)} used"
        }
        return FetchResult.Success(
            plan = if (freeTier) "free" else "key",
            windows = listOf(Window(label = "Credits", pct = pct, note = note, session = true)),
            asOf = now,
        )
    }

    /** Parses `loadCodeAssist` metadata to extract optional project id and tier label. */
    fun parseGeminiLoadCodeAssist(body: String): Pair<String?, String?>? {
        val obj = parseObj(body) ?: return null
        val cp = obj["cloudaicompanionProject"]
        val project = when (cp) {
            is JsonObject -> cp["id"]?.asStringOrNull()
            is JsonPrimitive -> cp.contentOrNull
            else -> null
        }
        val tierRaw = obj["currentTier"]?.asObjOrNull()?.get("id")?.asStringOrNull()
        val tier = tierRaw?.substringAfterLast('-')?.takeIf { it.isNotBlank() }
        return project to tier
    }

    /** Parses `retrieveUserQuota` JSON body into worst daily quota bucket. */
    fun parseGeminiQuota(body: String, tier: String?, now: Long): FetchResult {
        val obj = parseObj(body) ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val arr = runCatching { obj["buckets"]?.jsonArray }.getOrNull()
            ?: return failure(ErrorCode.INVALID_RESPONSE, "No quota data")
        var worstRemaining: Double? = null
        var worstReset: Long? = null
        var worstModel: String? = null
        for (el in arr) {
            val b = el.asObjOrNull() ?: continue
            val rem = b["remainingFraction"]?.asDoubleOrNull() ?: continue
            if (worstRemaining == null || rem < worstRemaining) {
                worstRemaining = rem
                worstReset = b["resetTime"]?.asStringOrNull()?.let(::parseIsoTimeMs)
                worstModel = b["modelId"]?.asStringOrNull()
            }
        }
        val rem = worstRemaining ?: return failure(ErrorCode.INVALID_RESPONSE, "No quota data")
        return FetchResult.Success(
            plan = tier,
            windows = listOf(
                Window(
                    label = "Daily",
                    pct = (1.0 - rem) * 100.0,
                    resetsAt = worstReset,
                    note = worstModel,
                    session = true,
                ),
            ),
            asOf = now,
        )
    }

    // ---------- Helpers ----------

    fun parseIsoTimeMs(text: String): Long? {
        val clean = text.trim()
        if (clean.isEmpty()) return null
        runCatching { return Instant.parse(clean).toEpochMilli() }
        runCatching { return LocalDate.parse(clean).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli() }
        return null
    }

    private fun fmtMoney(n: Double): String = String.format(Locale.US, "$%.2f", n)

    private fun parseObj(body: String): JsonObject? =
        runCatching { json.parseToJsonElement(body).jsonObject }.getOrNull()

    private fun JsonElement.asObjOrNull(): JsonObject? = this as? JsonObject
    private fun JsonElement.asStringOrNull(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
    private fun JsonElement.asDoubleOrNull(): Double? = (this as? JsonPrimitive)?.doubleOrNull
    private fun JsonElement.asLongOrNull(): Long? = (this as? JsonPrimitive)?.longOrNull
    private fun JsonElement.asBooleanOrNull(): Boolean? = (this as? JsonPrimitive)?.booleanOrNull
}
