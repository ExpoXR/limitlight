package com.expoxr.limitlight.data

import com.expoxr.limitlight.core.model.ErrorCode
import com.expoxr.limitlight.core.model.FetchResult
import com.expoxr.limitlight.core.model.ProviderParsers
import com.expoxr.limitlight.core.model.ProviderStates
import com.expoxr.limitlight.core.model.failure
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Direct HTTPS clients for each cloud AI provider, matching the exact endpoints, headers, error
 * semantics, and Retry-After handling of the Windows app.
 */
object ProviderApiClient {
    private const val TIMEOUT_MS = 15_000
    private const val CODEX_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann"
    private const val CODEX_REFRESH_URL = "https://auth.openai.com/oauth/token"
    private const val CODEX_SOON_MS = 5 * 60_000L

    private val json = Json { ignoreUnknownKeys = true }

    private data class HttpResp(
        val code: Int,
        val body: String,
        val retryAfterHeader: String?,
    )

    /**
     * Fetches live usage for [providerId] using [rawCredential]. If Codex rotates its refresh
     * token, [onCredentialUpdated] is called with the updated JSON credential so the caller can
     * re-encrypt and save it.
     */
    suspend fun fetch(
        providerId: String,
        rawCredential: String,
        nowMs: Long = System.currentTimeMillis(),
        onCredentialUpdated: ((String) -> Unit)? = null,
    ): FetchResult = withContext(Dispatchers.IO) {
        when (providerId) {
            "openrouter" -> fetchOpenRouter(rawCredential.trim(), nowMs)
            "claude" -> fetchClaude(rawCredential, nowMs)
            "codex" -> fetchCodex(rawCredential, nowMs, onCredentialUpdated)
            "copilot" -> fetchCopilot(rawCredential.trim(), nowMs)
            "cursor" -> fetchCursor(rawCredential, nowMs)
            "gemini" -> fetchGemini(rawCredential, nowMs)
            else -> failure(ErrorCode.UNKNOWN, "Unknown provider")
        }
    }

    private fun fetchOpenRouter(apiKey: String, nowMs: Long): FetchResult {
        if (apiKey.isBlank()) return failure(ErrorCode.NOT_LINKED, "Not linked")
        val headers = mapOf("Authorization" to "Bearer $apiKey", "Accept" to "application/json")

        val creditsResp = httpGet("https://openrouter.ai/api/v1/credits", headers)
            ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (creditsResp.code in 200..299) {
            return ProviderParsers.parseOpenRouterCredits(creditsResp.body, nowMs)
        }
        if (creditsResp.code == 401) return failure(ErrorCode.UNAUTHORIZED, "Invalid API key")
        if (creditsResp.code == 429) return rateLimited(creditsResp, nowMs)

        // /credits requires a management key; fall back to /key for standard API keys.
        val keyResp = httpGet("https://openrouter.ai/api/v1/key", headers)
            ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (keyResp.code == 401) return failure(ErrorCode.UNAUTHORIZED, "Invalid API key")
        if (keyResp.code == 429) return rateLimited(keyResp, nowMs)
        if (keyResp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${keyResp.code}")
        return ProviderParsers.parseOpenRouterKey(keyResp.body, nowMs)
    }

    private fun fetchClaude(raw: String, nowMs: Long): FetchResult {
        val cred = ProviderParsers.extractClaudeCredential(raw)
            ?: return failure(ErrorCode.NOT_LINKED, "Not linked")
        val expiresAt = cred.expiresAt
        if (expiresAt != null && expiresAt < nowMs) {
            return failure(ErrorCode.UNAUTHORIZED, "Token expired - paste a fresh token")
        }
        val resp = httpGet(
            url = "https://api.anthropic.com/api/oauth/usage",
            headers = mapOf(
                "Authorization" to "Bearer ${cred.accessToken}",
                "anthropic-beta" to "oauth-2025-04-20",
                "Accept" to "application/json",
            ),
        ) ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (resp.code == 401 || resp.code == 403) {
            return failure(ErrorCode.UNAUTHORIZED, "Token expired - paste a fresh Claude token")
        }
        if (resp.code == 429) return rateLimited(resp, nowMs)
        if (resp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${resp.code}")
        return ProviderParsers.parseClaudeUsage(resp.body, cred.subscriptionType, nowMs)
    }

    private fun fetchCodex(
        raw: String,
        nowMs: Long,
        onCredentialUpdated: ((String) -> Unit)?,
    ): FetchResult {
        var cred = ProviderParsers.extractCodexCredential(raw)
            ?: return failure(ErrorCode.NOT_LINKED, "Not linked")

        val expMs = ProviderParsers.extractJwtExpMs(cred.accessToken)
        if (expMs != null && expMs <= nowMs + CODEX_SOON_MS && cred.refreshToken != null) {
            refreshCodexToken(cred, "proactive_expiry")?.let { renewed ->
                cred = renewed
                onCredentialUpdated?.invoke(encodeCodexCredJson(renewed))
            }
        }

        var resp: HttpResp? = null
        for (attempt in 0..1) {
            val headers = buildMap {
                put("Authorization", "Bearer ${cred.accessToken}")
                put("Accept", "application/json")
                put("User-Agent", "LimitLight")
                cred.accountId?.let { put("ChatGPT-Account-Id", it) }
            }
            resp = httpGet("https://chatgpt.com/backend-api/wham/usage", headers)
                ?: return failure(ErrorCode.OFFLINE, "Offline")
            if (attempt == 0 && (resp.code == 401 || resp.code == 403) && cred.refreshToken != null) {
                val renewed = refreshCodexToken(cred, "unauthorized_recovery")
                if (renewed != null && renewed.accessToken != cred.accessToken) {
                    cred = renewed
                    onCredentialUpdated?.invoke(encodeCodexCredJson(renewed))
                    continue
                }
            }
            break
        }
        val finalResp = resp ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (finalResp.code == 401 || finalResp.code == 403) {
            return failure(ErrorCode.UNAUTHORIZED, "Login expired - paste a fresh Codex token")
        }
        if (finalResp.code == 429) return rateLimited(finalResp, nowMs)
        if (finalResp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${finalResp.code}")
        return ProviderParsers.parseCodexCloudUsage(finalResp.body, nowMs)
    }

    private fun refreshCodexToken(
        cred: ProviderParsers.CodexCredential,
        reason: String,
    ): ProviderParsers.CodexCredential? {
        val rt = cred.refreshToken ?: return null
        val payload = buildJsonObject {
            put("client_id", CODEX_CLIENT_ID)
            put("grant_type", "refresh_token")
            put("refresh_token", rt)
            put("refresh_reason", reason)
        }.toString()
        val resp = httpPost(
            url = CODEX_REFRESH_URL,
            headers = mapOf("Content-Type" to "application/json", "Accept" to "application/json"),
            body = payload,
        ) ?: return null
        if (resp.code !in 200..299) return null
        val obj = runCatching { json.parseToJsonElement(resp.body).jsonObject }.getOrNull() ?: return null
        val nextAccess = (obj["access_token"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }
            ?: return null
        val nextRefresh = (obj["refresh_token"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: rt
        return cred.copy(accessToken = nextAccess, refreshToken = nextRefresh)
    }

    private fun encodeCodexCredJson(cred: ProviderParsers.CodexCredential): String = buildJsonObject {
        put(
            "tokens",
            buildJsonObject {
                put("access_token", cred.accessToken)
                cred.refreshToken?.let { put("refresh_token", it) }
                cred.accountId?.let { put("account_id", it) }
            },
        )
    }.toString()

    private fun fetchCopilot(token: String, nowMs: Long): FetchResult {
        if (token.isBlank()) return failure(ErrorCode.NOT_LINKED, "Not linked")
        val resp = httpGet(
            url = "https://api.github.com/copilot_internal/user",
            headers = mapOf(
                "Authorization" to "token $token",
                "Accept" to "application/json",
                "Editor-Version" to "vscode/1.99.0",
                "User-Agent" to "GitHubCopilotChat/0.26.7",
            ),
        ) ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (resp.code == 401 || resp.code == 403 || resp.code == 404) {
            return failure(ErrorCode.UNAUTHORIZED, "Token rejected or no Copilot plan")
        }
        if (resp.code == 429) return rateLimited(resp, nowMs)
        if (resp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${resp.code}")
        return ProviderParsers.parseCopilotUsage(resp.body, nowMs)
    }

    private fun fetchCursor(raw: String, nowMs: Long): FetchResult {
        val cred = ProviderParsers.extractCursorCredential(raw)
            ?: return failure(ErrorCode.UNAUTHORIZED, "Unreadable Cursor login")
        val resp = httpGet(
            url = "https://cursor.com/api/usage-summary",
            headers = mapOf(
                "Cookie" to "WorkosCursorSessionToken=${cred.userId}%3A%3A${cred.accessToken}",
                "Accept" to "application/json",
            ),
        ) ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (resp.code == 401 || resp.code == 403) {
            return failure(ErrorCode.UNAUTHORIZED, "Cursor session expired - paste a fresh token")
        }
        if (resp.code == 429) return rateLimited(resp, nowMs)
        if (resp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${resp.code}")
        return ProviderParsers.parseCursorUsage(resp.body, nowMs)
    }

    private fun fetchGemini(raw: String, nowMs: Long): FetchResult {
        val cred = ProviderParsers.extractGeminiCredential(raw)
            ?: return failure(ErrorCode.NOT_LINKED, "Not linked")
        val expiryDate = cred.expiryDate
        if (expiryDate != null && expiryDate < nowMs) {
            return failure(ErrorCode.UNAUTHORIZED, "Token expired - paste a fresh Gemini token")
        }
        val headers = mapOf(
            "Authorization" to "Bearer ${cred.accessToken}",
            "Content-Type" to "application/json",
            "Accept" to "application/json",
        )
        val laBody = """{"metadata":{"ideType":"IDE_UNSPECIFIED","platform":"PLATFORM_UNSPECIFIED","pluginType":"GEMINI"}}"""
        val laResp = httpPost("https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist", headers, laBody)
            ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (laResp.code == 401 || laResp.code == 403) {
            return failure(ErrorCode.UNAUTHORIZED, "Token expired or unsupported account")
        }
        if (laResp.code == 429) return rateLimited(laResp, nowMs)
        if (laResp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${laResp.code}")

        val (project, tier) = ProviderParsers.parseGeminiLoadCodeAssist(laResp.body)
            ?: return failure(ErrorCode.INVALID_RESPONSE, "Unreadable response")
        val qBody = if (!project.isNullOrBlank()) {
            buildJsonObject { put("project", project) }.toString()
        } else {
            "{}"
        }
        val qResp = httpPost("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota", headers, qBody)
            ?: return failure(ErrorCode.OFFLINE, "Offline")
        if (qResp.code == 401 || qResp.code == 403) {
            return failure(ErrorCode.UNAUTHORIZED, "Token expired or unsupported account")
        }
        if (qResp.code == 429) return rateLimited(qResp, nowMs)
        if (qResp.code !in 200..299) return failure(ErrorCode.UNKNOWN, "HTTP ${qResp.code}")
        return ProviderParsers.parseGeminiQuota(qResp.body, tier, nowMs)
    }

    private fun rateLimited(resp: HttpResp, nowMs: Long): FetchResult.Failure =
        failure(
            ErrorCode.RATE_LIMITED,
            "Rate limited",
            ProviderStates.retryAfterMs(resp.retryAfterHeader, nowMs),
        )

    private fun httpGet(url: String, headers: Map<String, String>): HttpResp? =
        execute("GET", url, headers, null)

    private fun httpPost(url: String, headers: Map<String, String>, body: String): HttpResp? =
        execute("POST", url, headers, body)

    private fun execute(
        method: String,
        url: String,
        headers: Map<String, String>,
        body: String?,
    ): HttpResp? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = true
                for ((k, v) in headers) setRequestProperty(k, v)
                if (body != null) {
                    doOutput = true
                    outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..399) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            HttpResp(code = code, body = text, retryAfterHeader = conn.getHeaderField("Retry-After"))
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
