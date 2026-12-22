# Windows packaging checklist

Run on a real Windows 10/11 PC before publishing a `windows-v*` release. Use the installer that CI
attached to the tag (or the `LimitLight-Setup` artifact of the commit). Tick each line.

## Install and upgrade

- [ ] **Fresh install** on a user account that never had LimitLight: the installer runs without an
      admin prompt, LimitLight starts, the first-run setup opens, the tray icon appears.
- [ ] **Upgrade from the previous version** (once there is one) keeps settings, theme, pill order, pasted keys
      and LLM counters; the setup does not open.
- [ ] **Non-admin account**: installs per user to `%LOCALAPPDATA%\Programs\LimitLight`.
- [ ] **Paths with spaces and non-ASCII characters**: a Windows user name like `Zoë Müller` works
      (settings save, log opens, LLM proxy starts).

## Running

- [ ] **Single instance**: starting LimitLight again opens Settings instead of a second pill.
- [ ] **Start with Windows** on: sign out and in, LimitLight starts. Off: it does not.
- [ ] **Sleep and resume**: after resume every provider refreshes once (log: `resume`), no burst.
- [ ] **Displays:** 100%, 125%, 150% and 200% scaling; two monitors with different scaling (move the
      pill between them in Settings > Display); a monitor left of or above the main one (negative
      coordinates); taskbar at the top, left and right (the pill stays below/beside it); unplugging
      the monitor the pill is on (it moves to the main screen); a 1366×768 screen with ten or more
      entries (the panel scrolls). Test data:
      `LIMITLIGHT_MOCK=85,97 LIMITLIGHT_MOCK_N=12 LIMITLIGHT_MOCK_STATES=1 npm start`.
- [ ] **Warning glow** at 100%: stops on hover / opening / after the set time (Settings > Appearance),
      the "Critical" text stays.
- [ ] **Small circle** and **Hide at the top** (Settings > Appearance), each alone and together: the
      mouse at the very top edge opens the pill without flicker, also with the taskbar at the top and
      at 150% scaling; clicks on a window below the hidden pill still work.
- [ ] **Claude after a night off**: with a login older than 8 hours, start LimitLight. Usage appears
      without a sign-in (log: `[claude] login renewal`). Repeat with Claude Code from npm (`.cmd`) and
      with only the Claude desktop app installed.
- [ ] **Antigravity**: with `agy` signed in, 5 h and weekly match `agy usage`.
- [ ] **Find local servers**: Ollama, and LM Studio on a changed port, are both found.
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
