# Windows packaging checklist

Run on a real Windows 10/11 PC before publishing a `windows-v*` release. Use the installer that CI
attached to the tag (or the `LimitLight-Setup` artifact of the commit). Tick each line.

## Install and upgrade

- [ ] **Fresh install** on a user account that never had LimitLight: the installer runs without an
      admin prompt, LimitLight starts, the first-run setup opens, the tray icon appears.
- [ ] **Upgrade from 1.4.0**: install 1.4.0, link Claude/Codex, add an LLM, change colours, then install
      the new version over it. Settings, colours, chosen screen, pasted keys and LLM counters are kept;
      the setup does not open; `llm-usage.v1.json` exists next to the converted `llm-usage.json`.
- [ ] **Upgrade from the previous 2.x** keeps everything, including the theme and pill order.
- [ ] **Migration from Usage Island**: with `%APPDATA%\usage-island\settings.json` present and no
      LimitLight data, first start copies settings and LLM counters, and Usage Island no longer starts
      with Windows.
- [ ] **Non-admin account**: installs per user to `%LOCALAPPDATA%\Programs\LimitLight`.
- [ ] **Paths with spaces and non-ASCII characters**: a Windows user name like `Zoë Müller` works
      (settings save, log opens, LLM proxy starts).

## Running

- [ ] **Single instance**: starting LimitLight again opens Settings instead of a second pill.
- [ ] **Start with Windows** on: sign out and in, LimitLight starts. Off: it does not.
- [ ] **Sleep and resume**: after resume every provider refreshes once (log: `resume`), no burst.
- [ ] **Display checklist** in `README.md` (scaling, mixed DPI, negative coordinates, taskbar edges,
      unplugging, 1366×768).
- [ ] **Keyboard**: `Ctrl+Alt+I` opens the pill with focus, Narrator reads the summary, `Esc` closes.
- [ ] **Reduced motion** (Settings > Accessibility > Visual effects > Animation effects off): no pulse,
      no moving light, static rings instead.
- [ ] **High contrast**: pill has a solid outline; Settings stays readable.

## Uninstall

- [ ] **Uninstall** from Settings > Apps removes the program and the autostart entry and **keeps**
      `%APPDATA%\limitlight` (settings, keys, counters, log).
- [ ] **Reinstall** after uninstall picks the kept settings up again.

## Artifact

- [ ] File name `LimitLight-Setup-<version>.exe`, version in the file properties and in Settings > About.
- [ ] Icon is the amber LimitLight pill in Explorer, the taskbar installer and the tray.
- [ ] Signed releases only: right-click > Properties > Digital Signatures shows ExpoXR and a timestamp.
