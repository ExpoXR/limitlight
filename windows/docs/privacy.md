# LimitLight for Windows: privacy and data

LimitLight runs on your PC only. It has **no ExpoXR server, no account, no analytics and no
telemetry**. It talks to the AI providers you linked, and to nothing else.

## What it reads on your PC

| Provider | File | What is used |
|---|---|---|
| Claude | `~/.claude/.credentials.json` | the Claude Code access token, to ask Anthropic for your usage. Never refreshed, stored, copied or logged. |
| Claude (tokens) | `~/.claude/projects/**/*.jsonl` | token counts and timestamps of your Claude Code sessions. No message text is kept. |
| Codex | `~/.codex/auth.json` | the Codex CLI's ChatGPT login, to ask ChatGPT for your usage. When it is about to expire it is renewed with its own refresh token (sent only to `auth.openai.com`) and the new tokens are written back to this file, as the Codex CLI does. Never stored elsewhere or logged. |
| Codex (fallback, tokens) | `~/.codex/sessions/**/rollout-*.jsonl` | rate-limit and token-count events. No message text is kept. |
| GitHub Copilot | the key you paste, or `gh auth token` | the token, to ask GitHub for your premium-request quota. |
| Cursor | `%APPDATA%\Cursor\User\globalStorage\state.vscdb` | Cursor's own login, read from an in-memory copy of the file. |
| Gemini CLI | `~/.gemini/oauth_creds.json` | the Gemini CLI token, to ask Google for your quota. Never refreshed. |
| Hermes Agent | `state.db` in `HERMES_HOME`, `%LOCALAPPDATA%\hermes`, `~/.hermes`, and `~/.hermes` in running WSL distros | the token counts and model of each session (`sessions` table), read-only. No message text is read. Nothing is sent anywhere. |
| Ollama app | `%LOCALAPPDATA%\Ollama\db.sqlite` (or `%APPDATA%`) | only the role, length and time of each chat message, plus the latest model name, read-only. The message text itself is never read into LimitLight. Nothing is sent anywhere. |
| OpenRouter | the key you paste | the key, to ask OpenRouter for your credits. |

The `~/.claude`, `~/.codex` and `~/.gemini` folders above are also looked for inside any **running**
WSL distro (at `\\wsl.localhost\<distro>\home\<user>\...`), so a CLI you signed in to under WSL is
recognised. LimitLight never starts a WSL distro to do this; it only reads ones already running.
Codex is also recognised from its session logs alone, so a login kept in the Windows Credential
store (not in `auth.json`) still works.

When you press **Link** for Claude and no Claude Code CLI is installed, LimitLight runs the Claude
Code that the Claude desktop app ships (under `%APPDATA%\Claude\claude-code\`), in a visible
terminal, so you can sign in. It is the same signed Anthropic program the desktop app runs itself;
nothing is downloaded, and Claude's login is only read, never written.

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
| Find local servers | `http://127.0.0.1` ports 11434, 1234, 8080, 8000 (model lists only) | only when you press the button, or when the LLMs tab opens with no LLM; never leaves this PC |

"Unofficial" endpoints are the ones the providers' own tools use. They can change or stop working
without notice; LimitLight then shows the provider as unavailable and keeps the last numbers.

## LLM token counter (local proxy)

Your app sends a request to `http://127.0.0.1:<port>`; LimitLight forwards it unchanged to the server
you entered and reads the token counts from the answer. Request and response bodies are never stored
or logged. The address only listens on this PC; requests from web pages are refused unless you set an
access token. If the server is not on this PC, your requests (and any API key your app sends) travel
over the network to it.

**Count every app** (Ollama, optional, asked first) changes one Windows user setting,
`OLLAMA_HOST=127.0.0.1:11435`, and restarts Ollama. LimitLight then answers on Ollama's usual port.
Browser requests are passed on with their `Origin` so Ollama's own origin check applies as before.
Turning it off removes the setting again.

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
| Hermes Agent (beta) | tokens today / total | 2026-11-09 (schema v31 docs) | session totals: a session counts for the day it started |
| Ollama app (beta) | estimated tokens today / total | 2026-11-09 (app schema v19 source) | no token counts stored by Ollama: about 4 characters per token |
| OpenRouter | credits used | 2026-11-06 (fixtures) | `/credits` needs a management key, otherwise the key's own limit |

"Fixtures" means checked against recorded response shapes, not against a live account on that date.
