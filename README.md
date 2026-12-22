# LimitLight

![LimitLight for Windows: the open panel with Claude and Codex usage, the small pill and the idle circle](windows/docs/cover.png)

**The light that watches your AI limits.** Free and open source (MIT), made by
[ExpoXR](https://expoxr.com).

LimitLight shows at a glance how much of your AI limits you have used (Claude, Codex, GitHub Copilot,
Cursor, Gemini CLI, Antigravity, OpenRouter) and counts tokens for your own local LLMs. It talks only to the
providers you link: no ExpoXR server, no account, no analytics.

| Platform | Folder | What it is | Status |
|---|---|---|---|
| Windows | [`windows/`](windows/) | Floating pill and tray app (Electron) | **1.0.0**, see [windows/README.md](windows/README.md) |
| Android | [`android/`](android/) | Phone app with home-screen widgets | **0.6.0**, in development, no download yet |
| Wear OS | [`wearos/`](wearos/) | App, Tile and complications, fed by the phone | **0.6.0**, in development, no download yet |

## Download

Windows: `LimitLight-Setup-<version>.exe` from the
[releases page](https://github.com/ExpoXR/limitlight/releases). Install notes and
everything the app can do: [windows/README.md](windows/README.md).

## Windows at a glance

- **Nine sources:** Claude, Codex, GitHub Copilot, Cursor, Gemini CLI, Google Antigravity and
  OpenRouter, plus Ollama's own chat window and Hermes Agent on your PC.
- **Stays signed in.** Claude's login lasts about 8 hours; LimitLight lets the official Claude Code
  renew it, so you do not sign in again at every start.
- **Often no CLI needed.** Claude and Codex also link through their desktop apps or VS Code
  extensions, Copilot and OpenRouter through a pasted key, and Cursor through its own login.
- **Status you can trust.** Each provider says whether its numbers are current, stale (with their age
  and the reason), loading or failing. Codex usage comes from the cloud, so work on servers counts.
  Claude is polled gently, with backoff and saved numbers across restarts.
- **Settings in the ExpoXR design**, in Dark or Light, keyboard operable, with a first-run setup.
  Options include border colour, corner radius, opacity, warning levels, when the warning glow stops,
  pill order and the number of collapsed items.
- **A pill that fits any screen.** It respects reduced motion and high contrast, and opens with
  `Ctrl+Alt+I` with keyboard focus.
- **Out of the way when you want it.** Optionally the pill shrinks to a small circle while no AI is
  working, or hides at the top of the screen until you point at it.
- **Finds your local LLM servers** on any port (Ollama, LM Studio, llama.cpp, Jan and more) and
  tracks several models per server.
- **Local LLM token counter** with a hardened proxy: web pages are refused, access tokens are
  optional, and limits and backpressure are enforced.
- **Robust:** event-timestamped token counts, crash-safe files, a bounded and redacted log,
  diagnostics, and isolated windows.

## Android and Wear OS (in development)

Version 0.6.0 is a work in progress, not a finished app.

- **Watch:** the app (usage rings and a provider list), the Tile and the watch-face complications
  exist in the source. The watch never goes online; it shows only what the phone sends.
- **Phone:** still a placeholder. The dashboard, the widgets and the provider connections are not
  built yet, so the watch has no real data to show.
- **Shared core:** provider states, rate-limit backoff, warning levels and the watch snapshot, ported
  from the Windows app and unit tested.

All changes: [CHANGELOG.md](CHANGELOG.md).

## Repository

| Path | Content |
|---|---|
| `windows/` | The Windows app: source, tests, docs (`windows/docs/`: packaging checklist, code signing, privacy) |
| `fixtures/` | Synthetic provider responses and session logs, shared by the Windows and Android tests |
| `android/` | Gradle project: `core/` (shared Kotlin logic and design tokens) and `app/` (phone) |
| `wearos/` | The watch app, built as the `:wear` module of `android/` |
| `.github/workflows/windows.yml` | Windows CI: tests, smoke run, screenshots, installer; `windows-v*` tags publish a release |
| `CHANGELOG.md` | Release notes per platform (`windows-vX.Y.Z`, `android-vX.Y.Z`) |

## Design system

LimitLight is a member of the ExpoXR design system: product key `limitlight`, signature amber
`#f6a800`, accent indigo `#6174e8`. The canonical source is `website/Design/system/tokens.css`, and the
contract, including LimitLight's registration and the floating-pill exception E-003, is in the ExpoXR
root `Design-full.md`. These files are generated and must never be edited by hand:

- `windows/renderer/expoxr-system.css` and `windows/renderer/fonts/*`
- `android/core/src/main/kotlin/com/expoxr/limitlight/core/design/ExpoTokens.kt`

To change them, edit the canonical source, then run `npm run design:sync && npm run design:check` in
`website/`.

## Privacy

What each app reads, sends and stores, and how to remove it: [windows/docs/privacy.md](windows/docs/privacy.md).

---

Made by [ExpoXR](https://expoxr.com)
