# Changelog

All notable changes to LimitLight are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) per platform (`windows-vX.Y.Z`,
`android-vX.Y.Z`).

## [Unreleased]

## Windows 1.0.0 - 2026-12-22

The first public version. Versions below 1.0.0 were internal test builds.

### Added

- Google Antigravity (beta): 5-hour and weekly limits of the fullest model group, read through Google's own `agy usage --json` (Antigravity CLI 1.5.22 or newer), at most every 10 minutes. LimitLight never touches Antigravity's sign-in.
- Settings > Appearance > **Shrink to a small circle while no AI is working**: 30 seconds after the last activity the pill becomes a circle with one dot, or a triangle / square when a limit is near. Off by default.
- Settings > Appearance > **Hide at the top of the screen until I point at it**: about 10% of the pill stays visible; the mouse at the top edge or `Ctrl+Alt+I` brings it back. Off by default.
- Claude and Codex can be linked without a separate CLI: the one inside their VS Code extensions is used (VS Code, Cursor, Windsurf, Antigravity). Codex explains that signing in through its app or extension is enough.

### Changed

- **Find local servers** finds LLM servers on any port, by the program that listens there (Ollama, LM Studio, llama.cpp, Jan, KoboldCpp, LocalAI, Lemonade, Foundry Local, Msty; Python, WSL and Docker when they answer with a model list), knows six more usual ports, lists servers that need an API key, and runs whenever **Add LLM** is opened.
- Gemini CLI says that Google ended it for personal accounts in June 2026 and points to Antigravity.
- Cursor's login is read with the built-in SQLite, like Hermes and Ollama. The `sql.js` dependency is gone; the app has no runtime dependencies left.

### Removed

- Everything that carried data over from older test builds: the "Usage Island" import, the conversion of 0.7.0 LLM counters, and the 0.7.0 log cleanup.

### Fixed

- Claude no longer asks for a new sign-in at every start. Its login lasts about 8 hours and only Claude Code renews it; when it has expired, LimitLight now runs `claude auth status`, which makes the official Claude Code renew and save it (no prompt, no usage). Without a network, Claude shows "Offline" instead of "Sign-in expired".
- A web server on port 8080 or 8000 that is no LLM server is no longer offered as one, and LM Studio's models are listed on its card (it answers Ollama's address with HTTP 200 and an error, which counted as "no models").
- A linked Claude, Codex or Gemini account without a CLI no longer shows "CLI not found" and an **Install** button.
- Sign-ins without a login file (Antigravity, GitHub CLI) are fetched as soon as Settings sees them, not at the next poll.
- Cursor logins that were still in the database's write-ahead log were missed.
- OpenRouter's `Retry-After` is respected after a rate limit, as for every other provider.
- A local model with a quotation mark in its name stopped the pill from updating.
- On a fresh PC, Claude, Codex and Gemini often showed "Not linked" or "CLI not found" even after the CLI or the desktop app was installed. LimitLight now finds a CLI by its full path, trying the common install folders first (`~/.local/bin` for Claude's native installer, `%APPDATA%\npm`, and WinGet links) before the live PATH, so a CLI whose folder the installer never added to PATH is still found. Where several results are returned (for example an npm shim and its `.cmd`), the runnable one is chosen.
- When no Claude Code CLI is installed, **Link** now signs in with the Claude Code that the Claude desktop app ships (`%APPDATA%\Claude\claude-code\<version>` or the MSIX install), newest version first. A stand-alone CLI is always preferred over it. LimitLight itself never writes Claude's credentials.
- A CLI signed in inside WSL is now recognised. Claude, Codex and Gemini logins, and their token counts, are read from `.claude`, `.codex` and `.gemini` in the home of each running WSL distro, in addition to the Windows profile. As before, only already-running distros are read, so a check never starts WSL.
- Codex is recognised from its local session logs alone, so a ChatGPT login kept in the OS keyring (`cli_auth_credentials_store = keyring` or `auto`), or an API-key login with no `auth.json`, no longer shows as "Not linked".
- The sign-in terminal now runs the CLI with `call` and its exact path, so an npm `.cmd` shim returns control to the script and its `pause`/errors stay visible, and a `%` in a folder name on PATH is no longer mangled.
- GitHub Copilot's automatic `gh auth token` detection now uses the current PATH and the common install folders, so a `gh` installed after LimitLight started is found.
- **Re-check** (and the LLM tab's **Detect**) now clear the CLI, PATH and WSL caches first, so a CLI or sign-in completed moments earlier is picked up at once instead of after the 30-second cache expires.
- Settings > About > Diagnostics now reports, per CLI provider, whether the CLI was `found` and whether the login is `native`, `wsl` or `none`, plus whether the PowerShell PATH lookup succeeded. No file paths are included. A line is written to the log when a provider becomes linked or unlinked.
- The PowerShell PATH lookup timeout was raised from 5 to 15 seconds, so a slow first run on a new PC (cold cache, antivirus scan) no longer silently falls back to the startup PATH.

## Android and Wear OS 0.6.0 - in development

Not finished and not released: there is no download yet. The phone app is still a placeholder, so
nothing feeds the watch with real data so far.

### Added

- Gradle project in `android/` with the modules `:core` (pure Kotlin), `:app` (phone) and `:wear`
  (`wearos/`), on the generated ExpoXR design tokens.
- `:core`: the state model ported from the Windows app, with JUnit tests: explicit provider states
  (stale data keeps its age), the rate-limit backoff (60 s doubling to 10 min, `Retry-After`, calm
  period, restart-safe), warning levels (default 80/95), "highest risk" ordering, and the reset, age
  and status texts.
- `:core`: the watch snapshot (`/limitlight/snapshot`, version 1). It holds no secrets, ignores
  unknown keys and refuses newer versions.
- Wear OS app: a page with concentric usage rings that highlights the limit closest to its end, and
  a list of all providers with their windows and reset times. Both can ask the phone to refresh.
- Wear OS Tile: up to three providers, the age of the data and a **Sync** button.
- Wear OS complications (ranged value and short text) for one chosen provider and window, or always
  the highest risk.
- The watch never goes online: its data comes only from the phone, over the Wearable Data Layer.

### Changed

- `compileSdk` 37 (required by Compose 1.12); `targetSdk` stays 36 until the Play deadline is
  checked. Release builds shrink code and resources, and the apps opt out of cloud backup and device
  transfer.

## Windows 0.9.1 - 2026-11-11

### Fixed

- Windows: Settings, Accounts. Nothing could be typed or pasted into the GitHub Copilot and OpenRouter key fields: their key handler cancelled every key except Enter. Typing and pasting work again.
- Windows: Settings, Accounts. The GitHub Copilot and OpenRouter key fields accepted any text. A key is now checked for its format (GitHub token or `sk-or-v1-` key) before it is saved, and surrounding spaces are trimmed.
- Windows: Codex no longer shows "Login expired - run Codex once" after a restart. LimitLight renews the ChatGPT login itself (about 5 minutes before it expires, or after a rejection), re-checking the file before and after so it never overwrites a renewal done by the Codex CLI. This writes `~/.codex/auth.json` and calls `auth.openai.com`; Claude still needs Claude Code to renew its sign-in.

## Windows 0.9.0 - 2026-11-09

Sign-in fixes, clearer Settings, and token counting for AI on this PC: local LLM servers with
auto-detected models, Ollama's own chat window and Hermes Agent. Test builds before it were
`0.9.0-beta.1` to `0.9.0-beta.6`. Settings, keys and LLM counters from 0.8.0 carry over.

- Sign-in terminal: pasting the code at Claude's "Paste code here if prompted >" now works. Link used
  to start `cmd /c start` with ignored stdio, and `start` passed the empty (NUL) handles on, so the
  CLI never saw typed or pasted input. LimitLight now writes a small sign-in script and opens it
  through the Windows shell, in the user's default terminal (Windows Terminal on Windows 11).
- Sign-in terminal and CLI detection use the PATH Windows has now, not the one from when
  LimitLight started, so a CLI installed while LimitLight runs is found and runs. Folders with
  non-ASCII names (for example `C:\Users\Jürgen`) survive, because the script runs as UTF-8. The
  lookups are cached for 30 s.
- A finished Claude, Codex or Gemini sign-in (or sign-out) shows up within about 3 s: their login
  files are watched, and pressing "Re-check" is no longer needed. The CLIs also rewrite those files
  on every token refresh; while the numbers are current, such a change never polls faster than the
  provider's floor (3 min for Claude). Running rate-limit backoffs still apply.
- The Link toast says what to do: finish in the browser and paste with Ctrl+V or a right-click.
  For Gemini, choose "Login with Google" and then type /quit.
- Claude: an expired sign-in (`expiresAt`) is reported at once, with no rate-limited request spent
  on a certain 401.
- Every provider (Codex, Gemini, Copilot, Cursor, Claude) now honours the server's `Retry-After` on
  429, as seconds or as an HTTP date, through one shared parser in `provider-state.js`.
- `CLAUDE_CONFIG_DIR` and `CODEX_HOME` are honoured for the login, token counts and the activity
  light, all set once in `src/paths.js`. Their users no longer show as "Not linked".
- LLMs: "Add LLM" is now a (+) button that opens the form, and the form has a color picker. It
  offers the next palette color, which you can change. The form opens by itself when no LLM exists,
  and focus moves to the new LLM's name after adding.
- Settings: the "Saved" hint and other notices appear at the top right instead of over the Close
  button.
- Settings > Appearance: the Dark/Light switch has two equal halves, and its border no longer
  stretches across the row.
- Settings: the app version shows under the ExpoXR wordmark at the bottom left.
- LLMs: **Find local servers** checks Ollama (11434), LM Studio (1234), llama.cpp (8080) and vLLM (8000)
  on this PC. It lists each server with its models, marking the loaded ones, and adds one in a click.
  It runs by itself when the LLMs tab opens with no LLM.
- LLMs: token counts are kept per model as the server reports it, and shown on the card.
- LLMs: a card that is listening but has counted nothing explains why. The apps still call the server
  directly, so the card shows the address to use instead.
- LLMs: **Count every app automatically** (Ollama on Windows, asked first) counts every app without
  changing it. LimitLight moves Ollama to `127.0.0.1:11435` (user variable `OLLAMA_HOST`) and takes
  `localhost:11434` itself, passing browser requests on with their `Origin` so Ollama's own check
  still applies. Turning it off, or removing the LLM, restores Ollama. An `OLLAMA_HOST` set by the
  user is never overwritten. Diagnostics show the state.
- New provider: **Hermes Agent** (beta) shows tokens today and in total, with the latest model, read
  from Hermes' own `state.db`. It looks in `HERMES_HOME`, `%LOCALAPPDATA%\hermes`, `~/.hermes` and
  running WSL distros, and never starts WSL. The database is read-only through `node:sqlite` (bundled
  with Electron), which also reads the write-ahead log, so recent sessions count. Numbers from Windows
  and WSL are added together, and the activity light follows Hermes' writes.
- New provider: **Ollama app** (beta) estimates the tokens of chats in Ollama's own window. That
  window talks to its server directly, so no proxy and no "count every app" can see it. LimitLight
  reads only the role, length and time of each message from the app's `db.sqlite`, read-only; the
  app stores no token counts. The estimate uses about 4 characters per token, always shown with `~`.
  User and tool messages count as input, replies and thinking as output. The Ollama LLM card points
  to it.
- Shared read-only SQLite access (`src/sqlite.js`) for Hermes and the Ollama app.
- Settings are split clearly. **Accounts** now holds only cloud subscriptions and API keys. **LLMs**
  holds everything on this PC, local or cloud models, in two sections. **Apps on this PC** (Ollama
  app, Hermes Agent) are read from their own history; **Servers** are counted through a LimitLight
  address. Each tab links to the other, and the first-run summary lists accounts and apps separately.
- **Several models per server.** Every LLM card, and the Ollama app account, lists the models installed
  on the server (auto detected through `/api/tags` or `/v1/models`, cached for 30 s) and the models
  already counted, with usage today and in total. Ticking a model gives it its own pill entry
  (`source#model`) with its own color, and any number can be tracked. Tracked models still show when
  their source is hidden, follow its activity light, and take part in the pill order.
- One pill rule for every local source (Ollama app, Hermes Agent, each server). With models ticked,
  only those models show and the source's own entry no longer appears next to them; before, two
  ticked models showed three entries. **Group all models into one entry** shows the source once,
  with all models added up. With nothing ticked, the source shows once. The rule
  (`settings.displayMode`) is shared by the pill and the Appearance order list.
- Hermes Agent tracks models one by one too: its sessions are added up per model.
- Pill: a long plan, such as a model id, no longer squeezes the name away (Hermes showed only
  "NVIDIA-NEMOTRON-..."). The name keeps its space, the plan is cut, and hovering shows both.
- The model list for Hermes no longer logs a console error on every refresh.
- **Find local servers** lets you tick the models to track when adding a server.
- Proxy counts per model now keep days, not just totals, so a tracked model shows "today". Totals from
  0.9.0-beta.2 carry over. The Ollama app account splits its estimates by the model that answered each
  prompt.
- Settings: tracked models are stored as `models: { name: { color } }` (at most 50) on an LLM entry or a
  provider. IPC checks the shape, and pill-order ids may be up to 250 characters.
- Settings lists refresh after a checkbox toggle. A focused checkbox no longer counts as typing.

## Windows 0.8.0 - 2026-11-06

The first release from this monorepo: a reliability, security and design release over 0.7.0.
Test builds before it were `0.7.1-beta.1/2` and `0.8.0-beta.1/2/3`. Upgrading from 0.7.0 keeps
settings, colours, the chosen screen, pasted keys and LLM counters (`llm-usage.json` is converted;
the old file stays as `llm-usage.v1.json`).

- Monorepo created for the Windows app (`windows/`), the Android phone app (`android/`) and the
  Wear OS companion (`wearos/`). See `PLAN.md` for the roadmap.
- LimitLight is registered in the ExpoXR design system as product `limitlight` (signature amber
  `#f6a800`, accent indigo `#6174e8`). Two generated, never hand-edited files arrive from
  `website/`'s `npm run design:sync`: `windows/renderer/expoxr-system.css` (with fonts in
  `windows/renderer/fonts/`) and `android/core/.../design/ExpoTokens.kt`.

### Changes since 0.7.0

- Electron 33 → 45.2.3, electron-builder 25 → 26.18.0. The deprecated positional `console-message`
  arguments were replaced with the event object.
- Test harness: `npm run check` (ESLint recommended rules plus `node --test`, 24 offline tests over
  synthetic `fixtures/`), `npm run smoke` (real start with mock data, fails without a screenshot) and
  `npm run pack`. Stores resolve their folder through `src/paths.js`, so `LIMITLIGHT_USER_DATA` keeps
  tests and smoke runs away from real data, and modules no longer load Electron at import time.
- Windows CI on `windows-latest`: check, smoke screenshot artifact, NSIS installer artifact.
- `electron-winstaller`'s install script is denied (`allowScripts`): the Squirrel target is unused.
- Explicit provider state (`src/provider-state.js`): every provider is `loading`, `current`,
  `stale`, `error` or `unlinked`. A failed refresh after a success is now `stale` (previously it
  kept `ok: true`). The pill shows a text marker under the provider name, for example "Stale:
  Offline - updated 12m ago", "Loading..." or the error, with the retry time for rate limits.
- All six adapters return `windows[]` and coded errors (`offline`, `unauthorized`, `rate_limited`,
  `invalid_response`, `not_linked`, `no_data`, `unknown`); `Retry-After` HTTP dates are honoured.
  Settings > Accounts asks for a new sign-in only for a rejected login. Offline and rate-limited
  accounts show "temporarily unavailable" with the retry time and data age.
- "Re-check status" no longer throws away the last good numbers; a new or removed key does.
- `LIMITLIGHT_MOCK_STATES=1` adds stale, error and loading providers to the mock (used by smoke).
- Polling coordinator (`src/poller.js`): one controller per provider with at most one request in
  flight. Clicks during a refresh collapse into a single follow-up. The next poll is scheduled after
  the current one finishes (no `setInterval`), with ±10% jitter, at exactly the end of a rate-limit
  backoff, and re-planned at once when the refresh interval changes. A superseded request is
  aborted, and its result is dropped.
- A new or removed key aborts that provider's request in flight before re-checking. Quitting
  aborts all requests. After the PC wakes from sleep, every provider refreshes exactly once.
- The tray shows "Refreshing..." while a refresh runs, and its tooltip shows the last update time.
  Settings disables "Re-check status" while it runs.
- Codex re-reads a rollout file only when its size or mtime changed, so 1-second polling no longer
  reads 512 KB tails every second.
- Token accounting from event timestamps (`src/tokens.js`). Codex cumulative totals become
  per-event deltas: a session crossing midnight splits correctly, and a falling total counts as a
  reset. Files are indexed incrementally: append-only reads, rebuild on truncation or replacement,
  deleted files forgotten, entries older than 8 days pruned. Claude messages repeated across files
  (for example after resuming a session) count once. "Today" restarts at local midnight without a
  restart, and the rolling 7 days are DST-safe.
- The pill shows "Today X processed · Y new" for Claude and Codex. Processed includes prompt-cache
  reads; new matches the previous number. Hovering shows the rolling 7-day totals.
- LLM counters keep exact and estimated tokens apart (`llm-usage.json` schema v2, pure migration).
  The old file is kept as `llm-usage.v1.json`, and `~` now marks only the periods that contain
  estimates.
- Codex usage now comes from the cloud first (`chatgpt.com/backend-api/wham/usage`, read-only with
  the Codex CLI login), so Codex running on a server or another PC moves the bars. Local logs remain
  the fallback when there is no ChatGPT login, or when the cloud is unreachable but this PC's logs are
  fresh. Codex now refreshes at most every 60 s.
- When several AIs are in use at once, the orbiting light's trail carries every active AI's colour
  in pill order (first AI right behind the light). The trail grows with the count, and the pill's
  accessible name lists the AIs in use.
- Adaptive rate-limit backoff. After a 429 recovers, the provider keeps at least twice the wait that
  worked for 30 minutes, and a new 429 in that time escalates instead of starting over. The 0.7.0 log
  showed Claude's usage endpoint answering every other 60 s poll with 429.
- Crash-safe storage (`src/storage.js`): settings, saved keys and LLM counters are written to a temp
  file, flushed, and renamed into place, keeping the previous version as `.bak`. A damaged or missing
  file is restored from the backup, and Settings > Display shows a notice when that happens. Settings
  now carry `schemaVersion: 1`.
- A saved key that can no longer be decrypted asks you to paste it again instead of showing "Not linked".
- LLM ids use `crypto.randomUUID()`.
- Log (`src/log.js`): levels; rotation to `limitlight.1.log`–`.3.log` at 512 KB each (the old `.old`
  file is removed); redaction of bearer tokens, keys (`sk-…`, `gh?_…`), JWTs, cookies and the home
  folder before writing. The per-refresh "push" line is debug-only in installed builds
  (`LIMITLIGHT_DEBUG=1` turns it back on).
- Settings > About: **Open log folder** and **Copy diagnostics** (versions, screens, provider status
  codes, data age and proxy status; no keys, prompts, paths or host names).
- Settings > Appearance: island **corner radius** slider (0–24 px, default 20, live preview; the open
  panel uses 1.5×), included in "Reset look to default".
- Settings > About: **Clear log** (asks first; empties the log and removes its rotated copies).
- LLM proxy hardening (`src/llm.js`):
  - Addresses are validated: `http`/`https` only, no credentials or `?`/`#`, no loop back into a
    LimitLight port. Non-local servers get a warning.
  - Requests from web pages are refused unless the LLM has an optional access token. The token is
    stored encrypted and is never forwarded.
  - Hop-by-hop headers are stripped both ways and `host` is rewritten. Redirects pass through, and
    WebSocket upgrades get 501.
  - Limits: connect timeout, a configurable silence timeout (504), a 32 MB body limit (413), 16
    concurrent requests per LLM and 64 in total (503 with `Retry-After`), and header/body timeouts
    against slow clients, now actually enforced because Node checks them only every 30 s by default.
  - 503 during shutdown. Streaming uses `pipeline` with backpressure.
  - Estimates use about 4 characters per token of streamed text instead of 1 token per chunk.
- Settings > LLMs: listening badge, last success, active requests, last problem, **Test connection**
  (model list only), **Copy address**, access-token switch with copy, inline address validation,
  confirmation before reset or remove, and **Undo** for 10 s after removing.
- Settings redesigned on the ExpoXR design system (`data-expo-product="limitlight"`, workspace
  profile, derived `expoxr-system.css` with bundled Manrope and JetBrains Mono, no literal colours):
  - Dark/Light theme setting, applied before paint by `renderer/theme.js` and never taken from the OS.
  - Resizable window; ARIA tabs with arrow keys; focus rings; live regions; `<dialog>` confirmations
    (Escape cancels the dialog, not the window).
  - "Saved" toasts, inline validation, buttons disabled while busy.
  - Account badges with the last success time, and token breakdown for Claude and Codex.
  - Refresh tab with each provider's effective interval and next update, plus **Refresh now**.
  - The quick-pick buttons no longer affect the LLM preset buttons (0.7.0 bug).
- First-run setup (welcome, screen, accounts, look, finish). Only **Finish** completes it. Closing the
  window continues later from the tray's **Continue setup...** instead of popping up at every start.
  Upgraded users never see it.
- Appearance: warning levels (default 80/95), pill order, and the number of collapsed items before
  "+N". The pill uses all three.
- App and tray icon recoloured to the LimitLight palette (amber pill, ink and indigo lights).
- `design:check` now requires the Settings DOM contract and bans literal colours and 0.7/0.72rem font
  sizes in `windows/renderer/settings.css`.
- `LIMITLIGHT_DEBUG_SETTINGS_SHOT=<folder>` screenshots every Settings tab, or every setup step on a
  fresh profile. Settings console warnings and errors are logged.
- Provider response fixtures for Copilot, Cursor, Gemini, OpenRouter and Codex cloud moved to the
  shared `fixtures/` for the planned Android tests.
- Claude rate limits:
  - The usage endpoint is now asked at most every 3 minutes, and backoff goes up to 10 minutes. The
    endpoint is reported to stay limited even at 5 minutes.
  - The last good data and the backoff state survive a restart (`provider-cache.json`, crash-safe).
    A restart shows the saved numbers ("Saved from last run") at once and waits out the interval
    instead of firing a request that gets a 429.
- Appearance: **Border color** for the pill's edge and top reflection (previously always white). The
  glass now has a 20% minimum opacity so numbers stay readable (E-003); "Transparency" is renamed
  "Opacity".
- Pill layout:
  - The window is sized to the measured content, up to three columns, and stays inside the chosen
    screen's work area (below a top or side taskbar). The open panel scrolls when the screen is too
    small. Checked with 12 entries on 1366×768 and on a 420 px-high screen.
  - Long names, notes and reset texts end in "…" instead of wrapping. The status line sits under the
    name.
  - Limit levels show as icon plus words ("▲ Nearing limit", "■ Critical"), and a critical value in
    the collapsed pill gets "!".
  - Reduced motion turns the pulse and the moving light into static rings. High contrast adds a solid
    outline.
  - `Ctrl+Alt+I` pins the pill with keyboard focus and an accessible summary of every provider. `Esc`
    or the shortcut again closes it.
- IPC isolation:
  - Separate preloads: the pill (`preload-island.js`) gets only usage events and its own window
    controls. Settings (`preload-settings.js`, `window.limitlight`) gets the rest.
  - Every handler refuses calls from the other window or a sub-frame, and payloads are shape-checked
    (`src/ipc.js`: unknown keys refused, numbers bounded, strings capped, ids checked against the
    providers and LLMs).
  - Both windows are sandboxed; navigation, new windows and webviews are blocked. Content Security
    Policy: `script-src 'self'`, `connect-src 'none'`. External links use an exact allowlist.
- Mock: `LIMITLIGHT_MOCK_N` above 6 adds fake local LLMs for layout tests.
- Warning glow acknowledgement (`renderer/glow.js`): a limit warning stops glowing once seen (when
  you point at the pill, open it, or after a set time), configurable in Settings > Appearance > "Stop
  the warning glow". Defaults: on hover and on opening, no timer. The "Nearing limit" / "Critical"
  text stays. The glow returns when usage rises to the next level, when another AI gets there, or
  after the limit resets.
- A provider logged out between runs drops its saved numbers at startup, instead of after its first
  poll.
- Release (W10):
  - `windows-v*` tags set the version, build, sign when `WINDOWS_CSC_LINK` / `WINDOWS_CSC_KEY_PASSWORD`
    exist (with an Authenticode check), and publish the installer as a GitHub release. Tags with a
    hyphen become pre-releases.
  - Every CI run uploads screenshots (`npm run shots`: all Settings tabs, all setup steps, a 12-entry
    pill).
- Installer named `LimitLight-Setup-<version>.exe`; package version `0.8.0-beta.3`. Only the sql.js
  build Cursor uses is bundled (app.asar 31 MB to 1.1 MB, installer 132 MB to 122 MB).
- Docs: `windows/docs/packaging-checklist.md` (install, upgrade, migration, non-admin, uninstall,
  autostart, single instance, special paths), `windows/docs/signing.md` (secrets, cloud/HSM
  certificates, rotation), and `windows/docs/privacy.md` (files read, endpoints, storage, proxy,
  diagnostics, removal, provider compatibility table).

## Windows 0.7.0

- Baseline before this roadmap: floating usage pill, six providers, local LLM counting proxy.
