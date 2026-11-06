// One-time carry-over from the old "Usage Island" install (data folder %APPDATA%\usage-island).
// Runs before settings are loaded. Never throws.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { log } = require('./log');

const LEGACY_DIR = 'usage-island';
// Autostart registry value of the old app. Electron names it "electron.app.<app name>"
// (seen on a real install: HKCU\...\Run\electron.app.Usage Island). Others are fallbacks.
const LEGACY_RUN_NAMES = ['electron.app.Usage Island', 'usage-island', 'Usage Island'];
// secrets.json is NOT copied: it is encrypted with a key kept in Chromium's "Local State" of the old folder,
// so it cannot be read here. Pasted keys (Copilot, OpenRouter) have to be linked again once.
const FILES = ['settings.json', 'llm-usage.json'];

function migrateLegacy() {
  try {
    const dest = app.getPath('userData');
    const src = path.join(app.getPath('appData'), LEGACY_DIR);
    if (path.resolve(src).toLowerCase() === path.resolve(dest).toLowerCase() || !fs.existsSync(src)) return;

    // Old app would otherwise start at login next to this one -> two pills.
    if (app.isPackaged) for (const name of LEGACY_RUN_NAMES) app.setLoginItemSettings({ openAtLogin: false, name });

    if (fs.existsSync(path.join(dest, 'settings.json'))) return; // already migrated / fresh settings exist
    fs.mkdirSync(dest, { recursive: true });
    const copied = FILES.filter((f) => {
      const from = path.join(src, f);
      if (!fs.existsSync(from)) return false;
      fs.copyFileSync(from, path.join(dest, f));
      return true;
    });
    log('[migrate] copied from old Usage Island folder', copied);
  } catch (e) {
    log('[migrate] failed', String(e && e.message));
  }
}

module.exports = { migrateLegacy };
