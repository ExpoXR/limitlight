# LimitLight

**The light that watches your AI limits.**

A floating glass pill at the top of your Windows screen. It shows how much of your Claude, Codex, Copilot, Cursor, Gemini and OpenRouter limits you have used (5-hour window, weekly, monthly), and counts tokens for your own local LLMs.

## Install (non-technical)
1. Download `LimitLight-Setup-<version>.exe` from the [GitHub releases](../../../releases) and double-click it.
2. Windows SmartScreen says "unknown publisher" (the app is not signed yet, see `docs/signing.md`): click **More info** then **Run anyway**.
3. Follow the short setup (screen, accounts, look) and click **Finish**.

No admin rights needed. Uninstall from Windows Settings > Apps.

### Upgrading from Usage Island
LimitLight is the new name of Usage Island (same app, new look). Uninstall **Usage Island** first (Settings > Apps), then install LimitLight. Your settings, colors, chosen screen and LLM counters carry over automatically. Keys you pasted (GitHub Copilot, OpenRouter) cannot be carried over: paste them again once in Settings > Accounts. Claude, Codex, Cursor and Gemini link themselves.

## Use
- Hover the pill: expands. Click it to keep it open. `Ctrl+Alt+I` keeps it open **and** gives it keyboard focus (screen readers read a summary of every provider); `Esc` or `Ctrl+Alt+I` again closes it.
- The pill grows to fit what you have linked (up to three columns) and stays inside the chosen screen's work area, below a top taskbar. If it does not fit, the open panel scrolls.
- First start: a short setup (welcome, screen, accounts, look, finish). Close it any time and continue from the tray icon > **Continue setup**.
- Tray icon (bottom-right): Refresh, **Display** (switch monitor), **Settings**, Start with Windows, Quit. While a refresh runs it says "Refreshing..."; the tooltip shows the last update time.
- **Settings** (ExpoXR design, Dark or Light, fully keyboard operable):
  - **Display**: pick the screen, start with Windows.
  - **Appearance**: theme, pill glass color, border color (the thin edge and the light reflection on top, white by default), opacity (at least 20% so numbers stay readable) and corner radius (live preview), warning levels (default 80% / 95%), activity light, pill order, and how many items the collapsed pill shows before "+N".
  - **Accounts**: link, unlink and color each provider; badges say Linked, Needs sign-in, Offline, Rate limited (with retry time), Beta provider unavailable or Disabled, plus the last successful update. Claude and Codex also show today's and the last 7 days' tokens.
  - **LLMs**: the local token counters (see below).
  - **Refresh**: interval, plus each provider's effective interval and next update, and **Refresh now**.
  - **About**: version, **Open log folder**, **Clear log**, **Copy diagnostics**.
- Every change saves at once ("Saved"). Removing an LLM, resetting a counter, unlinking a key and clearing the log ask first; a removed LLM can be restored with **Undo** for 10 seconds.
- Amber glow at "nearing limit", pulsing red at "critical"; both levels are set in Appearance. Each provider also says it in words ("▲ Nearing limit", "■ Critical"), so colour is never the only sign. With Windows' "Animation effects" off, the pulse and the moving light become static rings; in high-contrast mode the pill gets a solid outline.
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

Each LLM card shows whether its address is listening, the last success, active requests and the last problem, with **Test connection** (asks the server for its model list, never runs a paid generation) and **Copy address**.

### Proxy security and limits
- The local address listens on `127.0.0.1` only. Requests from web pages (any request with an `Origin` or a cross-site `Sec-Fetch-Site` header) are refused, so a website you visit cannot use your LLM through LimitLight.
- **Access token** (per LLM, optional): turn it on to let browser-based apps in and keep every other program on the PC out. Apps send it as `X-LimitLight-Token: <token>`, or as `Authorization: Bearer <token>` when they need no API key of their own. The token is stored encrypted and never forwarded to the server.
- Addresses must be `http://` or `https://`, without a user name, password, `?` or `#`. An address pointing back at a LimitLight port is refused. Servers that are not on this PC get a warning, because requests and API keys then travel over the network.
- Limits: 10 s to connect, 32 MB per request (larger gets `413`), 16 parallel requests per LLM and 64 in total (more gets `503` with `Retry-After`), and slow or stalled clients are cut off. A server that sends nothing for 300 s is given up on (`504`); raise this in Settings > LLMs for long answers.
- Streaming respects backpressure: a slow app slows the server down instead of filling memory. Hop-by-hop headers are removed, redirects are passed to your app (not followed), and WebSocket upgrades get `501`.

## Activity animation
A light orbits the pill while an AI is in use (local Claude/Codex activity, or usage going up, including usage from other PCs or servers). When several AIs work at the same time, the light's trail carries all their colors: the first AI right behind the light, then the second, third and so on, in pill order. Toggle in Settings > Appearance.

## Notes
- Glass is a tinted translucent look with sheen and rim light. True blur of the desktop behind the pill is not possible in a transparent Windows window.
- Account linking opens the official `claude auth login` / `codex login` in a terminal. The app never sees your password.
- Claude refresh is floored at 3 minutes: Anthropic's usage endpoint rate-limits hard (about one call per 2 minutes observed). If it still answers 429, LimitLight backs off by itself (1 min, doubling up to 10 min, or the server's `Retry-After`) and keeps a slower pace for 30 minutes afterwards. The last good numbers and the backoff survive a restart (`provider-cache.json`), so restarting shows the saved numbers ("Saved from last run") instead of an error, and never re-asks before the interval is over. Settings > Accounts only asks you to sign in again when a login is actually rejected.

## Data sources (all local / read-only)
- Claude: calls Anthropic usage endpoint with the token in `~/.claude/.credentials.json`. Token is never stored, logged, or sent anywhere else. If it expires, use Claude Code once.
- Codex: asks ChatGPT for your account's usage with the login in `~/.codex/auth.json` (the same endpoint the Codex CLI uses, unofficial). This is account-wide, so Codex running on a server or another PC is counted too. The login is never refreshed, stored or logged; if it expires, run Codex once. Without a ChatGPT login (API key only), or while ChatGPT is unreachable but Codex is running on this PC, it falls back to `rate_limits` in the newest `~/.codex/sessions/**/rollout-*.jsonl`. Refreshed at most every 60 s.
- "Today" tokens (Claude, Codex): summed per event from this PC's local session logs, by each event's own time. "Processed" counts every token the model handled, including prompt-cache reads; "new" leaves cache reads out. Hover for the rolling 7-day totals. Work on other machines is not in these token counts (the usage bars do include it).

## Develop
Requires Node 22+ (CI uses Node 24). Electron downloads its binary on first start.
```
npm ci
npm start                    # dev run
npm run check                # ESLint + unit tests (offline, never touches your real data)
npm run smoke                # starts the app with mock data, saves dist/smoke.png, fails without it
npm run shots                # screenshots of every Settings tab, every setup step and a 12-entry pill (dist/shots)
npm run pack                 # unpacked Windows build in dist/win-unpacked
npm run dist                 # builds dist/LimitLight-Setup-<version>.exe (also regenerates assets/app-icon.png)
```
Tests use synthetic data from `../fixtures/` and point every store at a temp folder through
`LIMITLIGHT_USER_DATA`. CI (`.github/workflows/windows.yml`) runs check, smoke, screenshots and the NSIS build on
`windows-latest` for every push and pull request, and keeps the screenshots and the installer as
artifacts.

### Release
1. Add the changes under a new version heading in `../CHANGELOG.md`.
2. Run the [packaging checklist](docs/packaging-checklist.md) on a real Windows PC with the CI
   installer of that commit.
3. Tag and push: `git tag windows-v2.0.0 && git push origin windows-v2.0.0`. A tag with a hyphen
   (`windows-v2.1.0-beta.1`) becomes a pre-release.

CI sets the version from the tag, builds, signs when the certificate secrets exist
([docs/signing.md](docs/signing.md)), checks the signature, and publishes the installer as a GitHub
release. What LimitLight reads, sends and stores: [docs/privacy.md](docs/privacy.md).
Fake 5h percentages for Claude and Codex to test the warn colors:
```
LIMITLIGHT_MOCK=85,97 npm start                        # bash
$env:LIMITLIGHT_MOCK="85,97"; npm start                # PowerShell
```
If launched from inside VS Code and it errors `Cannot read properties of undefined (reading 'requestSingleInstanceLock')`, unset `ELECTRON_RUN_AS_NODE`.

### Assets
- `assets/app-icon.png` - the app/tray icon (black pill, two dots). Generated by `npm run icon` (`scripts/make-icon.js`). Do not name it `icon.png`: on Windows that is the same file as `Icon.png`.
- `assets/Icon.png`, `assets/ExpoXR-Logo.png`, `assets/ExpoXR-Logo_White.png` - ExpoXR brand files, shown in Settings > About.

## Display test checklist
Before a release, check the pill on a real Windows PC: 100%, 125%, 150% and 200% scaling; two monitors with different scaling (move the pill between them in Settings > Display); a monitor placed left of or above the main one (negative coordinates); the taskbar at the top, left and right; unplugging the monitor the pill is on (it moves to the main screen); a 1366×768 screen with ten or more entries (the panel scrolls). `LIMITLIGHT_MOCK=85,97 LIMITLIGHT_MOCK_N=12 LIMITLIGHT_MOCK_STATES=1 npm start` fills the pill with test data.

## Troubleshooting
Tray icon > **Open log file** (`%APPDATA%\limitlight\limitlight.log`, rotated to `.1`-`.3` at 512 KB, 2 MB at most). Settings > About has **Open log folder** and **Copy diagnostics** (versions, screens and status codes only). Tokens, keys, cookies and your user folder are redacted before anything is written. Start with `LIMITLIGHT_DEBUG=1` to log every refresh.

Settings, saved keys and LLM counters are written crash-safely: a damaged file is restored from its `.bak` copy, and Settings says so.

---

Made by [ExpoXR](https://expoxr.com)

<a href="https://expoxr.com"><img src="assets/ExpoXR-Logo.png" alt="ExpoXR" width="220" /></a>
