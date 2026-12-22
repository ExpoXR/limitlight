# LimitLight for Windows

**The light that watches your AI limits.** Version 1.0.0.

A floating glass pill at the top of your screen shows how much of your AI limits you have used:
Claude and Codex (5-hour and weekly windows), GitHub Copilot, Cursor, Gemini CLI, Antigravity and
OpenRouter.
It also counts tokens for Hermes Agent and for your own local LLMs. Hover to see details, and set it up once.

Free and open source (MIT), made by [ExpoXR](https://expoxr.com).

## Highlights

- **Correct, honest numbers.** Every provider shows whether its data is current, stale (with its age
  and the reason), loading or failing. Old numbers are never passed off as current. Refreshes never
  overlap, and the app refreshes once after your PC wakes from sleep.
- **Stays signed in to Claude.** When Claude's login expires, LimitLight lets the official Claude
  Code renew it. You do not sign in again at every start.
- **Google Antigravity** (beta): 5-hour and weekly limits, read through Google's own CLI.
- **Often no CLI needed.** Claude and Codex also link through their desktop apps or VS Code
  extensions (see [Supported AIs](#supported-ais)).
- **Finds local LLM servers on any port**, and tracks several models per server.
- **Small circle or hidden.** Optionally the pill shrinks to a circle while no AI is working, or
  hides at the top of the screen until you point at it.
- **Cloud usage for Codex.** Codex running on a server or another PC moves the bars too.
- **Gentle with rate limits.** Claude is asked at most every 3 minutes, and the app slows down by
  itself after a rate limit. A restart shows the last numbers ("Saved from last run") instead of an
  error.
- **Accurate token counts.** Counts are taken per event, so they stay correct across midnight and
  daylight-saving changes. The pill shows "processed" (including prompt-cache reads) and "new".
- **Settings** in the ExpoXR design, in Dark or Light, fully keyboard operable, with a first-run
  setup.
- **More control over the look**: border colour, corner radius, warning levels, pill order, how many
  items the collapsed pill shows, and when the warning glow stops.
- **A pill that fits.** It grows with what you have linked, stays inside your screen, and scrolls
  when the screen is too small. It respects reduced motion and high contrast, and can be used from
  the keyboard.
- **Safer.** The local LLM proxy refuses web pages, enforces limits and offers access tokens. Files
  are written crash-safely, the log is bounded and redacted, and the two windows are isolated from
  each other.

Full list: [`../CHANGELOG.md`](../CHANGELOG.md).

## Install

1. Download `LimitLight-Setup-<version>.exe` from the
   [GitHub releases](https://github.com/ExpoXR/limitlight/releases) and double-click it.
2. Windows SmartScreen says "unknown publisher" because the app is not signed yet
   ([docs/signing.md](docs/signing.md)). Click **More info**, then **Run anyway**.
3. Follow the short setup (welcome, screen, accounts, look) and click **Finish**.

No admin rights are needed. It installs for your user only and starts with Windows (you can change
that in the setup or in Settings). Uninstall from Windows Settings > Apps. Your settings are kept
in `%APPDATA%\limitlight` for a reinstall.

## Using the pill

- **Hover** the pill to open it. **Click** it to keep it open.
- **`Ctrl+Alt+I`** keeps it open *and* gives it keyboard focus, so screen readers read a summary of
  every provider. **`Esc`**, or the shortcut again, closes it.
- The collapsed pill shows one dot and percentage per provider (the short window, for example 5 h),
  up to your chosen number of items, then "+N". The open panel shows every window with its reset
  time, plus today's tokens for Claude and Codex.
- **Status text** under each name: "▲ Nearing limit", "■ Critical", "Stale: Offline - updated 12m
  ago", "Saved from last run", "Loading..." or the error. Colour is never the only sign.
- **Warning glow:** amber at "nearing limit" (default 80%) and pulsing red at "critical" (default
  95%). It stops once you have seen it: when you point at the pill, open it, or after a set time
  (Settings > Appearance). It comes back when usage rises to the next level, when another AI gets
  there, or after the limit resets.
- **Activity light:** while an AI is working, a light runs round the pill. With several AIs at once,
  its trail carries all their colours, in pill order.
- **Small circle** (Settings > Appearance, off by default): 30 seconds after the last AI stops working,
  the pill shrinks to a circle with one dot, or ▲ / ■ when a limit is near. Pointing at it opens the
  panel as usual.
- **Hide at the top** (Settings > Appearance, off by default): the pill slides up until about 10% is
  visible. Move the mouse to the top edge, or press `Ctrl+Alt+I`, and it comes back.
- The pill grows to fit what you have linked (up to three columns), stays inside the chosen screen's
  work area (below a top taskbar), and scrolls when it does not fit.
- With Windows' **Animation effects** off, the pulse and the moving light become still rings. In
  **high contrast**, the pill gets a solid outline.

**Tray icon** (bottom right): Refresh now ("Refreshing..." while it runs; the tooltip shows the last
update), Pin open / close, Display (switch monitor), Continue setup (until setup is finished),
Settings, Start with Windows, ExpoXR website, Open log file, Quit.

## Settings

Dark or Light (chosen in Appearance, never taken from Windows). Every change saves at once and says
"Saved". Removing an LLM, resetting a counter, unlinking a key and clearing the log ask first. A
removed LLM can be restored with **Undo** for 10 seconds.

| Tab | What you can do |
|---|---|
| **Display** | Pick the screen for the pill (click or arrow keys), start with Windows. |
| **Appearance** | Theme. Pill glass colour, **border colour** (edge and top reflection, white by default), **opacity** (20% minimum so numbers stay readable) and **corner radius** (0–24 px), with live preview and "Reset look to default". Warning levels. **Stop the warning glow**: on hover, on opening, after N seconds or minutes. Activity light on/off. **Small circle** while no AI is working. **Hide at the top of the screen** until you point at it. **Pill order** and how many items the collapsed pill shows. |
| **Accounts** | Cloud subscriptions and API keys only (Claude, Codex, GitHub Copilot, Cursor, Gemini CLI, Antigravity, OpenRouter). Link, unlink and colour each one; show or hide it on the pill. Badges: Linked, Needs sign-in, Offline, Rate limited (with retry time), Beta provider unavailable, Disabled, plus the last successful update. Claude and Codex also show today's and the last 7 days' tokens. |
| **LLMs** | AI on this PC, whether it uses local or cloud models. **Apps on this PC** (Ollama app, Hermes Agent) are read from their own history. **Servers** are counted through a LimitLight address (see below). |
| **Refresh** | The interval (1 second to 24 hours), each provider's real interval and next update, and **Refresh now**. |
| **About** | Version, **Open log folder**, **Clear log**, **Copy diagnostics**. |

## Supported AIs

Only linked accounts show on the pill.

| AI | How it links | Shows | Refreshed |
|---|---|---|---|
| Claude | Claude Code login | 5 h and weekly | at most every 3 min |
| Codex | Codex CLI login (ChatGPT) | 5 h and weekly, account-wide | at most every 60 s |
| GitHub Copilot (beta) | paste a GitHub token, or `gh auth login` | monthly premium requests | at most every 60 s |
| Cursor (beta) | reads your Cursor login on this PC | monthly plan usage | at most every 60 s |
| Gemini CLI (beta) | Gemini CLI login; company accounts only, Google ended it for personal accounts in June 2026 | daily quota (lowest model bucket) | at most every 60 s |
| Antigravity (beta) | Antigravity CLI login (`agy login`), version 1.5.22 or newer | 5 h and weekly (fullest model group) | at most every 10 min |
| Ollama app (beta) | reads the chat history of Ollama's own window | estimated tokens (`~`, about 4 characters each) today and in total, latest model | at most every 30 s |
| Hermes Agent (beta) | reads Hermes' own session history (Windows or a running WSL) | tokens today and in total, latest model | at most every 30 s |
| OpenRouter | paste an API key | credits used | at most every 60 s |

**Without installing a CLI:**

| AI | Possible? |
|---|---|
| Claude | Yes. **Link** uses the Claude Code inside the Claude desktop app or the VS Code extension. |
| Codex | Yes. Sign in with ChatGPT in the Codex app or the VS Code extension; LimitLight reads the same login. |
| GitHub Copilot, OpenRouter | Yes. Paste a token or key. |
| Cursor | Yes. Its login on this PC is read. |
| Gemini, Antigravity | No. Google permits other programs to read these limits only through its own CLI. |

Linking opens the official `claude auth login`, `codex login`, `gemini` or `agy login` in a terminal; LimitLight
never sees your password. The terminal opens in your default terminal app. If the sign-in asks for
a code, paste it with Ctrl+V (Windows Terminal) or a right-click (classic console). LimitLight
notices the finished sign-in by itself within a few seconds. Pasted keys are stored encrypted with
Windows DPAPI. Beta providers, and the
Claude and Codex usage endpoints, are unofficial and may change without notice. LimitLight then shows
the provider as unavailable and keeps the last numbers.

**Rate limits:** Anthropic's usage endpoint rate-limits hard. If a provider answers "too many
requests", LimitLight waits (1 minute, doubling up to 10 minutes, or the server's `Retry-After`) and
keeps a slower pace for 30 minutes afterwards. The last good numbers and the waiting time survive a
restart.

## Where the numbers come from

- **Claude:** Anthropic's usage endpoint, using the token in `~/.claude/.credentials.json`. That
  token lasts about 8 hours. When it has expired, LimitLight runs `claude auth status` unseen, which
  makes the official Claude Code renew and save its own login; no prompt is sent and no usage is spent.
  LimitLight itself never writes, stores, logs or sends the login anywhere else. A login inside WSL is
  not renewed: use Claude Code there once.
- **Codex:** ChatGPT's usage endpoint (the one the Codex CLI uses), using the login in
  `~/.codex/auth.json`. When that login is about to expire, LimitLight renews it the way the Codex CLI
  does (with the login's own refresh token, sent only to `auth.openai.com`) and saves the new tokens
  back to the same file. It is account-wide, so Codex on servers and other PCs counts. Without a
  ChatGPT login (API key only), or while ChatGPT is unreachable but Codex runs on this PC, it reads
  `rate_limits` from the newest `~/.codex/sessions/**/rollout-*.jsonl`.
- **Tokens today** (Claude, Codex): summed per event from this PC's session logs. "Processed" counts
  every token the model handled, including prompt-cache reads; "new" leaves cache reads out. Hover,
  or open Settings > Accounts, for the rolling 7 days. Work on other machines is not in these counts
  (it is in the usage bars).

Everything LimitLight reads, sends and stores: [docs/privacy.md](docs/privacy.md).

## LLM token counter

Settings > **LLMs** > **+ Add LLM**: LimitLight looks for servers on this PC and lists each one with
its models; one click adds it (**Find local servers** looks again). It finds Ollama, LM Studio,
llama.cpp, Jan, KoboldCpp, LocalAI, Lemonade, Foundry Local and Msty on **any** port, by the program
that listens there; servers in Python, WSL or Docker (vLLM and others) when they answer with a model
list; and the usual ports of the others. A server that needs an API key is listed without its models. Or add a name and your server's address yourself (presets: Ollama `http://localhost:11434`,
LM Studio `http://localhost:1234`, llama.cpp `http://localhost:8080`, OpenAI), and pick its color. Each LLM gets a local
address such as `http://127.0.0.1:8801` (OpenAI-style apps: `.../v1`). Point your app there instead
of the real server. LimitLight forwards everything unchanged and adds up the tokens from the answers:
streaming or not, in OpenAI, Anthropic and Ollama formats. If a server reports no token counts, they
are estimated (about 4 characters per token) and shown with `~`. Exact and estimated counts are kept
apart.

**Several models:** each LLM card (and the **Ollama app** account) has a **Models** list. It shows the
models installed on the server, found automatically through `/api/tags` or `/v1/models`, plus every
model already counted, each with its usage today and in total. The same works for Hermes Agent, whose
models come from its own history. One rule decides how a source shows on the pill:

- **Models ticked:** only those models show, each as its own entry and color. The source itself is
  not shown.
- **Group all models into one entry:** the source shows once, with every model added up.
- **Nothing ticked:** the source shows once.

Their order is set with the others in Settings > Appearance. When adding a server from **Find local servers**, tick its models to track
them right away. A model keeps its own counts from the moment it is seen in traffic, and the Ollama
app account splits its estimates by the model that answered.

Tokens only count for requests that go through LimitLight. A card that says "Listening" but stays at
0 means your apps still call the server directly; the card says so. Chats in **Ollama's own window**
never pass any proxy (the app talks to its server directly). They are counted from its chat history
as the **Ollama app** account instead. That app stores no token counts, so these are estimates. Counts are also kept per model,
as the server names it.

**Count every app (Ollama on Windows):** instead of changing every app, LimitLight can take Ollama's
own address. It moves Ollama to `127.0.0.1:11435` by setting the Windows user variable `OLLAMA_HOST`,
restarts Ollama, and listens on `http://localhost:11434` itself. Every app is then counted with no
change. Browser requests pass through with their `Origin`, so Ollama's own origin check still decides.
While LimitLight is not running, apps cannot reach Ollama, so keep **Start with Windows** on. Turning
it off, or removing the LLM, removes the variable and restarts Ollama on its usual port. LimitLight
never overwrites an `OLLAMA_HOST` you set yourself.

If your app cancels a request, LimitLight cancels it on the server too and keeps the tokens counted
so far. LimitLight must be running for the address to work.

Each LLM card shows whether its address is listening, the last success, active requests and the
last problem, with **Test connection** (asks for the model list, never runs a paid generation),
**Copy address**, the real server address, an optional access token, **Reset counter** and **Remove**.

### Proxy security and limits
- The local address listens on `127.0.0.1` only. Requests from web pages are refused (any request
  with an `Origin` or a cross-site `Sec-Fetch-Site` header), so a website you visit cannot use your
  LLM through LimitLight.
- **Access token** (optional, per LLM): lets browser-based apps in and keeps every other program on
  the PC out. Apps send it as `X-LimitLight-Token: <token>`, or as `Authorization: Bearer <token>`
  when they need no API key of their own. It is stored encrypted and never forwarded.
- Addresses must be `http://` or `https://`, without a user name, password, `?` or `#`. An address
  pointing back at LimitLight is refused. Servers that are not on this PC get a warning, because
  requests and API keys then travel over the network.
- **Limits:**
  - 10 s to connect.
  - 32 MB per request (larger gets `413`).
  - 16 parallel requests per LLM and 64 in total (more gets `503` with `Retry-After`).
  - Slow or stalled apps are cut off.
  - A server silent for 300 s is given up on (`504`); change this in Settings > LLMs for long
    answers.
- **Streaming:** a slow app slows the server down instead of filling memory. Hop-by-hop headers are
  removed, redirects go back to your app (they are not followed), and WebSocket upgrades get `501`.

## Troubleshooting

- **Log:** tray > **Open log file**, or Settings > About > **Open log folder**
  (`%APPDATA%\limitlight\limitlight.log`). It rotates to `.1`–`.3` at 512 KB, so it never exceeds
  2 MB. Tokens, keys, cookies and your user folder are removed before anything is written. **Clear
  log** empties it. Start with `LIMITLIGHT_DEBUG=1` to log every refresh.
- **Copy diagnostics** (Settings > About) puts versions, screens and status codes on the clipboard
  for a support message. It contains no keys, tokens, prompts or file paths.
- **Damaged settings:** settings, keys and counters are written crash-safely. A damaged file is
  restored from its `.bak` copy, and Settings > Display says so.
- **Claude shows "Rate limited":** wait; it retries by itself and keeps the last numbers. Restarting
  does not help, and does not hurt either.
- **A provider says "Needs sign-in":** use the official tool once (Claude Code, `codex`, `gemini`, or
  open Cursor), then Settings > Accounts > **Re-check status**.
- **True blur behind the glass** is not possible in a transparent Windows window. The glass is a
  tinted, translucent look with a reflection and a rim light.

## Develop

Requires Node 22+ (CI uses Node 24). Electron downloads its binary on first start.

```
npm ci
npm start           # run from source
npm run check       # ESLint + 100+ offline unit tests (never touches your real data)
npm run smoke       # start with mock data, save dist/smoke.png, fail without it
npm run shots       # screenshots: every Settings tab, every setup step, a 12-entry pill (dist/shots)
npm run pack        # unpacked Windows build in dist/win-unpacked
npm run dist        # dist/LimitLight-Setup-<version>.exe (also regenerates assets/app-icon.png)
```

Test data instead of real accounts:

```
LIMITLIGHT_MOCK=85,97 npm start                                         # bash: 5 h values for the first providers
$env:LIMITLIGHT_MOCK="85,97"; npm start                                 # PowerShell
LIMITLIGHT_MOCK=85,97 LIMITLIGHT_MOCK_N=12 LIMITLIGHT_MOCK_STATES=1 LIMITLIGHT_ACTIVE=1 npm start
#   12 entries (fake LLMs above 6), stale/error/loading examples, activity light on
```

`LIMITLIGHT_USER_DATA=<folder>` uses a separate profile, so your real settings are never touched.
If `npm start` from VS Code fails with `Cannot read properties of undefined (reading
'requestSingleInstanceLock')`, unset `ELECTRON_RUN_AS_NODE`.

**Layout:**
- `main.js` wires windows, tray, polling and IPC.
- `src/` holds providers, provider state, local server detection, poller, backoff, tokens, storage, log, LLM proxy and IPC
  validation.
- `renderer/` holds the pill (`index.html`, `app.js`, `glow.js`) and Settings (`settings.*`,
  `theme.js`).
- `preload-island.js` and `preload-settings.js` give each window only what it needs.
- `test/` holds the unit tests; the synthetic data is in `../fixtures/`.

**Design:** Settings uses the ExpoXR design system. `renderer/expoxr-system.css` and
`renderer/fonts/` are generated from `website/Design/system/tokens.css`; never edit them by hand (see
the [root README](../README.md)).

**Icon:** `assets/app-icon.png` (amber pill with an ink and an indigo light) is generated by
`npm run icon` (`scripts/make-icon.js`). Do not name it `icon.png`: on Windows that is the same file
as `Icon.png`.

**CI** (`../.github/workflows/windows.yml`, on `windows-latest`) runs check, smoke, screenshots and
the installer build on every push to `main`/`master` and on pull requests, and keeps the screenshots
and the installer as artifacts.

## Release

1. Put the changes under a new version heading in [`../CHANGELOG.md`](../CHANGELOG.md).
2. Push, and wait for the **Windows** workflow to pass.
3. Run the [packaging checklist](docs/packaging-checklist.md) on a real Windows PC with that run's
   installer. Its "Running" section covers scaling, several monitors, taskbar positions and
   1366×768.
4. Tag and push, for example `git tag windows-v1.0.0 && git push origin windows-v1.0.0`. A tag with a
   hyphen (`windows-v1.1.0-beta.1`) becomes a pre-release.

CI takes the version from the tag, builds, signs when the certificate secrets exist
([docs/signing.md](docs/signing.md)), checks the signature, and publishes the installer as a GitHub
release. The installer is never committed to the repository; it is over GitHub's 100 MB file limit.

---

Made by [ExpoXR](https://expoxr.com)

<a href="https://expoxr.com"><img src="assets/ExpoXR-Logo.png" alt="ExpoXR" width="220" /></a>
