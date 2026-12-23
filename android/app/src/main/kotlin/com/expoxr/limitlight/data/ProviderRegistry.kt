package com.expoxr.limitlight.data

import com.expoxr.limitlight.core.model.ProviderParsers

data class ProviderSpec(
    val id: String,
    val name: String,
    val color: String,
    val beta: Boolean = false,
    val minPollSec: Int = 60,
    val authLabel: String,
    val placeholder: String,
    val helpText: String,
    val endpointSummary: String,
    val loginUrl: String,
    val loginLabel: String,
    val docsUrl: String,
    val docsLabel: String = "Docs",
) {
    /** Returns null when [raw] looks valid for this provider, or a human-readable error otherwise. */
    fun validateInput(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return "Please paste your credential."
        return when (id) {
            "openrouter" -> if (ProviderParsers.OPENROUTER_KEY_REGEX.matches(trimmed)) null
                else "Not an OpenRouter key. It starts with sk-or-v1-."
            "copilot" -> if (ProviderParsers.GITHUB_TOKEN_REGEX.matches(trimmed)) null
                else "Not a GitHub token. It starts with ghp_, gho_, ghu_, or github_pat_."
            "claude" -> if (ProviderParsers.extractClaudeCredential(trimmed) != null) null
                else "Paste a Claude OAuth token or ~/.claude/.credentials.json contents."
            "codex" -> if (ProviderParsers.extractCodexCredential(trimmed) != null) null
                else "Paste a ChatGPT/Codex access token or ~/.codex/auth.json contents."
            "cursor" -> if (ProviderParsers.extractCursorCredential(trimmed) != null) null
                else "Paste a Cursor JWT token or WorkosCursorSessionToken cookie value."
            "gemini" -> if (ProviderParsers.extractGeminiCredential(trimmed) != null) null
                else "Paste a Google OAuth access token or ~/.gemini/oauth_creds.json contents."
            else -> null
        }
    }
}

object ProviderRegistry {
    val ALL: List<ProviderSpec> = listOf(
        ProviderSpec(
            id = "openrouter",
            name = "OpenRouter",
            color = "#f472b6",
            beta = false,
            minPollSec = 60,
            authLabel = "OpenRouter API Key",
            placeholder = "sk-or-v1-...",
            helpText = "Paste an OpenRouter API key (or management key for total account credits). Stored encrypted on this device.",
            endpointSummary = "openrouter.ai/api/v1/credits (official)",
            loginUrl = "https://openrouter.ai/settings/keys",
            loginLabel = "Login / Keys",
            docsUrl = "https://openrouter.ai/docs/api-reference/overview",
        ),
        ProviderSpec(
            id = "claude",
            name = "Claude",
            color = "#e8855a",
            beta = false,
            minPollSec = 180,
            authLabel = "Claude OAuth Token or .credentials.json",
            placeholder = "sk-ant-oat01-... or paste ~/.claude/.credentials.json",
            helpText = "Tracks 5-hour and weekly Claude limits. Paste the accessToken from ~/.claude/.credentials.json (or the whole JSON file). Checked at most every 3 minutes.",
            endpointSummary = "api.anthropic.com/api/oauth/usage (unofficial)",
            loginUrl = "https://claude.ai/login",
            loginLabel = "Login",
            docsUrl = "https://docs.anthropic.com/en/docs/claude-code/overview",
        ),
        ProviderSpec(
            id = "codex",
            name = "Codex",
            color = "#6ee7b7",
            beta = false,
            minPollSec = 60,
            authLabel = "Codex auth.json or ChatGPT Token",
            placeholder = "Paste ~/.codex/auth.json or JWT access token",
            helpText = "Tracks 5-hour and weekly Codex cloud limits. Paste ~/.codex/auth.json (including refresh_token for automatic renewal) or your ChatGPT OAuth token.",
            endpointSummary = "chatgpt.com/backend-api/wham/usage (unofficial)",
            loginUrl = "https://chatgpt.com/codex/settings/usage",
            loginLabel = "Login",
            docsUrl = "https://github.com/openai/codex",
        ),
        ProviderSpec(
            id = "copilot",
            name = "GitHub Copilot",
            color = "#a78bfa",
            beta = true,
            minPollSec = 60,
            authLabel = "GitHub Token",
            placeholder = "ghp_... / gho_... / github_pat_...",
            helpText = "Tracks monthly Copilot premium request quota. Paste a GitHub OAuth or personal access token (from `gh auth token` or GitHub settings).",
            endpointSummary = "api.github.com/copilot_internal/user (unofficial)",
            loginUrl = "https://github.com/settings/tokens",
            loginLabel = "Login / Tokens",
            docsUrl = "https://docs.github.com/en/copilot",
        ),
        ProviderSpec(
            id = "cursor",
            name = "Cursor",
            color = "#60a5fa",
            beta = true,
            minPollSec = 60,
            authLabel = "Cursor JWT or Session Cookie",
            placeholder = "eyJ... or WorkosCursorSessionToken",
            helpText = "Tracks monthly Cursor plan usage. Paste your Cursor accessToken JWT or WorkosCursorSessionToken cookie value.",
            endpointSummary = "cursor.com/api/usage-summary (unofficial)",
            loginUrl = "https://cursor.com/dashboard?tab=usage",
            loginLabel = "Login",
            docsUrl = "https://docs.cursor.com",
        ),
        ProviderSpec(
            id = "gemini",
            name = "Gemini CLI",
            color = "#38bdf8",
            beta = true,
            minPollSec = 60,
            authLabel = "Google OAuth Token or oauth_creds.json",
            placeholder = "ya29.... or paste ~/.gemini/oauth_creds.json",
            helpText = "Tracks daily Gemini CLI quota (company/workspace accounts; Google ended Gemini CLI for personal accounts in June 2026).",
            endpointSummary = "cloudcode-pa.googleapis.com (unofficial)",
            loginUrl = "https://aistudio.google.com",
            loginLabel = "Login",
            docsUrl = "https://github.com/google-gemini/gemini-cli",
        ),
    )

    val byId: Map<String, ProviderSpec> = ALL.associateBy { it.id }
}
