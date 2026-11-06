# LimitLight

**The light that watches your AI limits.**

A floating glass pill at the top of your Windows screen. It shows how much of your Claude, Codex, Copilot, Cursor, Gemini and OpenRouter limits you have used (5-hour window, weekly, monthly), and counts tokens for your own local LLMs.

## Install (non-technical)
1. Double-click `LimitLight-Setup.exe`.
2. Windows SmartScreen says "unknown publisher" (app is unsigned): click **More info** then **Run anyway**.
3. Pick your screen in the setup window, click **Done**.

No admin rights needed. Uninstall from Windows Settings > Apps.

### Upgrading from Usage Island
LimitLight is the new name of Usage Island (same app, new look). Uninstall **Usage Island** first (Settings > Apps), then install LimitLight. Your settings, colors, chosen screen and LLM counters carry over automatically. Keys you pasted (GitHub Copilot, OpenRouter) cannot be carried over: paste them again once in Settings > Accounts. Claude, Codex, Cursor and Gemini link themselves.

## Use
- Hover the pill: expands. Click it or `Ctrl+Alt+I`: keep open.
- Tray icon (bottom-right): Refresh, **Display** (switch monitor), **Settings**, Start with Windows, Quit.
- **Settings** tabs: Display, Appearance (glass color + transparency, live), Accounts (link Claude/Codex and more), LLMs (token counter), Refresh (every N seconds/minutes/hours), About.
- Amber glow at 80%, pulsing red at 95%.
- Works with only one of Claude/Codex installed; missing one shows "Not signed in".

## Supported AIs
Only **linked** accounts show on the pill. Link in Settings > Accounts, pick a color for each.

| AI | How it links | Shows |
|----|--------------|-------|
| Claude | Claude Code login | 5h + weekly |
| Codex | Codex CLI login | 5h + weekly |
| GitHub Copilot (beta) | paste GitHub token, or `gh auth login` | monthly premium requests |
| Cursor (beta) | reads your Cursor login on this PC | monthly plan usage |
| Gemini CLI (beta) | Gemini CLI login | daily quota |
| OpenRouter | paste API key | credits used |

Beta providers use unofficial endpoints and may break. Pasted keys are stored encrypted (Windows DPAPI) in the app's data folder.

## LLM token counter
Settings > **LLMs**: add a name and the address of your LLM server (Ollama `http://localhost:11434`, LM Studio `http://localhost:1234`, llama.cpp, OpenAI-compatible APIs). Each LLM gets a local address like `http://127.0.0.1:8801`. Point your app there instead of the real server; LimitLight forwards everything unchanged and adds up tokens from the responses (works with streaming; OpenAI, Ollama and Anthropic formats). If a server reports no usage, tokens are estimated and shown with `~`. Shows today + total on the pill. If your app cancels a request, LimitLight cancels it on the real server too and keeps the tokens counted so far. LimitLight must be running for the proxy to work.

## Activity animation
A light orbits the pill in the active AI's color while it is in use (local Claude/Codex activity, or usage going up). Toggle in Settings > Appearance.

## Notes
- Glass is a tinted translucent look with sheen and rim light. True blur of the desktop behind the pill is not possible in a transparent Windows window.
- Account linking opens the official `claude auth login` / `codex login` in a terminal. The app never sees your password.
- Claude refresh is floored at 60s. If Anthropic rate-limits the request (HTTP 429), LimitLight backs off by itself (1 min, doubling up to 5 min, or the server's `Retry-After`), keeps showing the last known numbers marked "Stale" with their age and the retry time, and recovers on its own. Settings > Accounts only asks you to sign in again when a login is actually rejected.

## Data sources (all local / read-only)
- Claude: calls Anthropic usage endpoint with the token in `~/.claude/.credentials.json`. Token is never stored, logged, or sent anywhere else. If it expires, use Claude Code once.
- Codex: reads `rate_limits` from newest `~/.codex/sessions/**/rollout-*.jsonl`. Only updates when Codex runs; an expired window shows 0%.
- "Today" tokens: summed from local session logs.

## Develop
Requires Node 22+ (CI uses Node 24). Electron downloads its binary on first start.
```
npm ci
npm start                    # dev run
npm run check                # ESLint + unit tests (offline, never touches your real data)
npm run smoke                # starts the app with mock data, saves dist/smoke.png, fails without it
npm run pack                 # unpacked Windows build in dist/win-unpacked
npm run dist                 # builds dist/LimitLight-Setup.exe (also regenerates assets/app-icon.png)
```
Tests use synthetic data from `../fixtures/` and point every store at a temp folder through
`LIMITLIGHT_USER_DATA`. CI (`.github/workflows/windows.yml`) runs check, smoke and the NSIS build on
`windows-latest`.
Fake 5h percentages for Claude and Codex to test the warn colors:
```
LIMITLIGHT_MOCK=85,97 npm start                        # bash
$env:LIMITLIGHT_MOCK="85,97"; npm start                # PowerShell
```
If launched from inside VS Code and it errors `Cannot read properties of undefined (reading 'requestSingleInstanceLock')`, unset `ELECTRON_RUN_AS_NODE`.

### Assets
- `assets/app-icon.png` - the app/tray icon (black pill, two dots). Generated by `npm run icon` (`scripts/make-icon.js`). Do not name it `icon.png`: on Windows that is the same file as `Icon.png`.
- `assets/Icon.png`, `assets/ExpoXR-Logo.png`, `assets/ExpoXR-Logo_White.png` - ExpoXR brand files, shown in Settings > About.

## Troubleshooting
Tray icon > **Open log file** (`%APPDATA%\limitlight\limitlight.log`). It records each data refresh and any renderer errors.

---

Made by [ExpoXR](https://expoxr.com)

<a href="https://expoxr.com"><img src="assets/ExpoXR-Logo.png" alt="ExpoXR" width="220" /></a>
