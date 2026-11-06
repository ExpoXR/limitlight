# LimitLight for Windows: privacy and data

LimitLight runs on your PC only. It has **no ExpoXR server, no account, no analytics and no
telemetry**. It talks to the AI providers you linked, and to nothing else.

## What it reads on your PC

| Provider | File | What is used |
|---|---|---|
| Claude | `~/.claude/.credentials.json` | the Claude Code access token, to ask Anthropic for your usage. Never refreshed, stored, copied or logged. |
| Claude (tokens) | `~/.claude/projects/**/*.jsonl` | token counts and timestamps of your Claude Code sessions. No message text is kept. |
| Codex | `~/.codex/auth.json` | the Codex CLI's ChatGPT login, to ask ChatGPT for your usage. Never refreshed, stored or logged. |
| Codex (fallback, tokens) | `~/.codex/sessions/**/rollout-*.jsonl` | rate-limit and token-count events. No message text is kept. |
| GitHub Copilot | the key you paste, or `gh auth token` | the token, to ask GitHub for your premium-request quota. |
| Cursor | `%APPDATA%\Cursor\User\globalStorage\state.vscdb` | Cursor's own login, read from an in-memory copy of the file. |
| Gemini CLI | `~/.gemini/oauth_creds.json` | the Gemini CLI token, to ask Google for your quota. Never refreshed. |
| OpenRouter | the key you paste | the key, to ask OpenRouter for your credits. |

## Network calls

| Provider | Endpoint | Status |
|---|---|---|
| Claude | `https://api.anthropic.com/api/oauth/usage` | unofficial, at most every 3 minutes |
| Codex | `https://chatgpt.com/backend-api/wham/usage` | unofficial, at most every 60 seconds |
| GitHub Copilot | `https://api.github.com/copilot_internal/user` | unofficial (beta) |
| Cursor | `https://cursor.com/api/usage-summary` | unofficial (beta) |
| Gemini CLI | `https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist` and `:retrieveUserQuota` | unofficial (beta) |
| OpenRouter | `https://openrouter.ai/api/v1/credits`, `/key` | official |
| Your LLMs | the server address you entered | only your own requests, forwarded |

"Unofficial" endpoints are the ones the providers' own tools use. They can change or stop working
without notice; LimitLight then shows the provider as unavailable and keeps the last numbers.

## LLM token counter (local proxy)

Your app sends a request to `http://127.0.0.1:<port>`; LimitLight forwards it unchanged to the server
you entered and reads the token counts from the answer. Request and response bodies are never stored
or logged. The address only listens on this PC; requests from web pages are refused unless you set an
access token. If the server is not on this PC, your requests (and any API key your app sends) travel
over the network to it.

## What it stores

All in `%APPDATA%\limitlight`:

| File | Content |
|---|---|
| `settings.json` (+ `.bak`) | your choices: screen, colours, theme, order, intervals, LLM names and addresses |
| `secrets.json` (+ `.bak`) | keys you pasted and LLM access tokens, encrypted with Windows DPAPI (only your Windows account can decrypt them) |
| `llm-usage.json` (+ `.bak`, `llm-usage.v1.json` after an upgrade) | token counts per LLM and day, 60 days |
| `provider-cache.json` (+ `.bak`) | the last usage numbers and rate-limit backoff, so a restart shows them at once |
| `limitlight.log`, `.1`–`.3.log` | what happened (refreshes, errors), 2 MB at most. Tokens, keys, cookies and your user folder are removed before writing. Settings > About > **Clear log** empties it. |

**Copy diagnostics** (Settings > About) puts versions, screen sizes, provider status codes and proxy
status on the clipboard, for you to paste into a support message. It contains no keys, tokens,
prompts, file paths or host names, and is never sent anywhere by LimitLight.

## Removing your data

Uninstalling keeps `%APPDATA%\limitlight` so a reinstall keeps your settings. To remove everything,
delete that folder after uninstalling. Unlinking a provider in Settings deletes its saved key at once.

## Provider compatibility

| Provider | Shows | Last tested | Known limits |
|---|---|---|---|
| Claude | 5 h and weekly limit | 2026-11-06 | usage endpoint rate-limits hard; refreshed at most every 3 min |
| Codex | 5 h and weekly limit | 2026-11-06 | cloud endpoint unofficial; local logs as fallback |
| GitHub Copilot (beta) | monthly premium requests | 2026-11-06 (fixtures) | internal endpoint |
| Cursor (beta) | monthly plan usage | 2026-11-06 (fixtures) | session-cookie endpoint |
| Gemini CLI (beta) | daily quota (lowest bucket) | 2026-11-06 (fixtures) | token not refreshed by LimitLight: run `gemini` once when it expires |
| OpenRouter | credits used | 2026-11-06 (fixtures) | `/credits` needs a management key, otherwise the key's own limit |

"Fixtures" means checked against recorded response shapes, not against a live account on that date.
