const { app, BrowserWindow, Tray, Menu, screen, globalShortcut, ipcMain, nativeImage, shell } = require('electron');
const path = require('path');
const settings = require('./src/settings');
const secrets = require('./src/secrets');
const { PROVIDERS, byId } = require('./src/providers');
const { lastLocalActivity, RECENT_MS } = require('./src/activity');
const llm = require('./src/llm');
const { claudeTokens, codexTokens } = require('./src/tokens');
const accounts = require('./src/accounts');
const { log, logPath } = require('./src/log');
const backoff = require('./src/backoff');
const { migrateLegacy } = require('./src/migrate');
const ps = require('./src/provider-state');

const W = 720;
const H = 380;
const ICON = path.join(__dirname, 'assets', 'app-icon.png');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let win = null;
let settingsWin = null;
let tray = null;
const states = {}; // id -> provider state (src/provider-state.js)
const lastRise = {}; // id -> ts of last usage increase
let tokensState = { claude: null, codex: null };

// ---------- displays ----------
function targetDisplay() {
  const id = settings.load().displayId;
  const all = screen.getAllDisplays();
  return all.find((d) => d.id === id) || screen.getPrimaryDisplay();
}

function displayLabel(d, i) {
  const primary = d.id === screen.getPrimaryDisplay().id ? ' - Primary' : '';
  return `Display ${i + 1} (${d.size.width}x${d.size.height})${primary}`;
}

function place() {
  if (!win) return;
  const b = targetDisplay().bounds;
  const r = { x: Math.round(b.x + (b.width - W) / 2), y: b.y, width: W, height: H };
  win.setBounds(r);
  // Windows quirk: moving between different-DPI displays can resize; apply twice
  setTimeout(() => win && !win.isDestroyed() && win.setBounds(r), 60);
}

// ---------- windows ----------
function createIsland() {
  win = new BrowserWindow({
    width: W,
    height: H,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('console-message', (e) => log('[limitlight console]', e.level, e.message, `${path.basename(e.sourceId || '')}:${e.lineNumber}`));
  win.webContents.on('did-fail-load', (_e, code, desc) => log('[limitlight] did-fail-load', code, desc));
  win.webContents.on('render-process-gone', (_e, d) => log('[limitlight] render-process-gone', d));
  win.webContents.on('preload-error', (_e, p, err) => log('[limitlight] preload-error', p, String(err)));
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    place();
    win.showInactive();
    push();
  });
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  settingsWin = new BrowserWindow({
    width: 760,
    height: 580,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: 'LimitLight - Settings',
    backgroundColor: '#111114',
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  settingsWin.setMenu(null);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => (settingsWin = null));
}

// ---------- tray ----------
function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16, quality: 'best' }));
    tray.setToolTip('LimitLight');
    tray.on('click', () => tray.popUpContextMenu());
  }
  const s = settings.load();
  const cur = targetDisplay();
  const displays = screen.getAllDisplays().map((d, i) => ({
    label: displayLabel(d, i),
    type: 'radio',
    checked: d.id === cur.id,
    click: () => setDisplay(d.id),
  }));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Refresh now', click: refreshAll },
      { label: 'Pin open / close', accelerator: 'Ctrl+Alt+I', click: () => win && win.webContents.send('toggle-pin') },
      { type: 'separator' },
      { label: 'Display', submenu: displays },
      { label: 'Settings...', click: openSettings },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: !!s.autostart,
        click: (i) => setAutostart(i.checked),
      },
      { type: 'separator' },
      { label: 'ExpoXR website', click: () => shell.openExternal('https://expoxr.com') },
      { label: 'Open log file', click: () => shell.openPath(logPath()) },
      { label: 'Quit', click: () => app.quit() },
    ])
  );
}

function setDisplay(id) {
  settings.save({ displayId: id });
  place();
  buildTray();
}

function setAutostart(v) {
  settings.save({ autostart: v });
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: v });
  buildTray();
}

// ---------- data ----------
const cfgOf = (p) => (settings.load().providers || {})[p.id] || {};

function mockState() {
  const m = process.env.LIMITLIGHT_MOCK;
  if (!m) return null;
  const nums = m.split(',').map(Number);
  const n = Number(process.env.LIMITLIGHT_MOCK_N) || 2;
  const providers = PROVIDERS.slice(0, n).map((p, i) => ({
    id: p.id, name: p.name, color: cfgOf(p).color || p.color, status: 'current', plan: 'mock', dataAt: Date.now(),
    windows: [
      { label: '5h', pct: nums[i] ?? 40, resetsAt: Date.now() + 95 * 60000, session: true },
      { label: 'Week', pct: 30 + i * 20, resetsAt: Date.now() + 3 * 86400000 },
    ],
    tokens: i < 2 ? { today: 1200000, week: 8400000 } : null,
  }));
  // LIMITLIGHT_MOCK_STATES=1: third provider stale (offline 12m ago), fourth error, fifth loading
  if (process.env.LIMITLIGHT_MOCK_STATES) {
    if (providers[2]) Object.assign(providers[2], { status: 'stale', dataAt: Date.now() - 12 * 60000, error: { code: 'offline', message: 'Offline' } });
    if (providers[3]) Object.assign(providers[3], { status: 'error', windows: [], plan: null, error: { code: 'unauthorized', message: 'Open Cursor to sign in again' } });
    if (providers[4]) Object.assign(providers[4], { status: 'loading', windows: [], plan: null });
  }
  return { providers, active: process.env.LIMITLIGHT_ACTIVE ? providers.map((p) => p.id) : [], updatedAt: Date.now() };
}

function activeIds(shown, llms) {
  const now = Date.now();
  return [
    ...shown.filter((p) => now - lastLocalActivity(p.id) < RECENT_MS || now - (lastRise[p.id] || 0) < 60000).map((p) => p.id),
    ...llms.filter((l) => now - llm.lastActivity(l.id) < RECENT_MS).map((l) => l.id),
  ];
}

function llmEntries() {
  return settings.load().llms.filter((l) => l.enabled !== false).map((l) => {
    const st = llm.status(l.id);
    const c = llm.stats(l.id);
    return {
      id: l.id, name: l.name, color: l.color, llm: true, counters: c, windows: [], plan: 'LLM',
      status: st.error ? 'error' : 'current', error: st.error ? { code: 'unknown', message: st.error } : null,
    };
  });
}

function buildState() {
  const mk = mockState();
  if (mk) return mk;
  const shown = PROVIDERS.filter((p) => states[p.id] && states[p.id].status !== 'unlinked' && cfgOf(p).enabled !== false);
  const llms = llmEntries();
  return {
    providers: [...shown.map((p) => {
      const s = states[p.id];
      return {
        id: p.id,
        name: p.name,
        color: cfgOf(p).color || p.color,
        status: s.status,
        error: s.error,
        dataAt: s.dataAt,
        plan: s.data ? s.data.plan : null,
        windows: s.data ? s.data.windows : [],
        tokens: p.tokens ? tokensState[p.id] || null : null,
      };
    }), ...llms],
    active: activeIds(shown, llms),
    updatedAt: Date.now(),
  };
}

let lastActiveKey = '';
function push() {
  const st = buildState();
  lastActiveKey = st.active.join(',');
  log('push', st.providers.map((p) => ({ id: p.id, s: p.status, err: p.error && p.error.code, w: (p.windows || []).map((w) => Math.round(w.pct ?? -1)) })));
  if (win && !win.isDestroyed()) win.webContents.send('usage', st);
}

// cheap: only tells the pill which providers are in use right now
function activityTick() {
  const st = buildState();
  const key = st.active.join(',');
  if (key === lastActiveKey) return;
  lastActiveKey = key;
  if (win && !win.isDestroyed()) win.webContents.send('active', st.active);
}

// Only fresh successes reach here, so stale data can never start the activity orbit.
function trackRise(id, r) {
  const w = (r.windows || []).find((x) => x.session) || (r.windows || [])[0];
  const old = states[id] && states[id].data;
  const prev = old && ((old.windows || []).find((x) => x.session) || (old.windows || [])[0]);
  if (w && prev && typeof w.pct === 'number' && typeof prev.pct === 'number' && w.pct > prev.pct) lastRise[id] = Date.now();
}

async function pollProvider(p) {
  try {
    const linked = !!(await p.isLinked());
    if (!linked) {
      backoff.ok(p.id);
      states[p.id] = ps.unlink();
      return push();
    }
    states[p.id] = ps.linked(states[p.id]);
    // rate-limited recently: don't touch the network again until the backoff expires
    // (the state keeps its stale/error status and retryAt, so the pill keeps showing it).
    // 5s slack: the poll timer ticks every 60s and the 429 arrived a moment after its tick, so a strict
    // "> 0" would skip the tick that lands right at expiry and double every wait.
    if (backoff.remaining(p.id) > 5000) return push();
    const r = await p.fetch();
    const now = Date.now();
    if (r.ok) {
      backoff.ok(p.id);
      trackRise(p.id, r);
      states[p.id] = ps.succeeded(states[p.id], r, now);
    } else {
      const { retryAfterMs, ...error } = r.error;
      if (error.code === 'rate_limited') error.retryAt = now + backoff.fail(p.id, retryAfterMs);
      states[p.id] = ps.failed(states[p.id], error, now);
    }
    push();
  } catch (e) {
    log('[poll] failed', p.id, String(e && e.message));
  }
}

async function pollTokens() {
  try {
    tokensState.claude = await claudeTokens();
    tokensState.codex = codexTokens();
    push();
  } catch (e) {
    log('[tokens]', String(e && e.message));
  }
}

function refreshAll() {
  PROVIDERS.forEach(pollProvider);
  pollTokens();
}

let timers = [];
function schedule() {
  timers.forEach(clearInterval);
  const sec = settings.load().refreshSec;
  // each provider has a floor so network APIs are not hammered
  timers = PROVIDERS.map((p) => setInterval(() => pollProvider(p), Math.max(sec, p.minSec) * 1000));
}

function appearance() {
  const s = settings.load();
  return { ...s.glass, orbit: s.orbit };
}
function pushAppearance() {
  if (win && !win.isDestroyed()) win.webContents.send('appearance', appearance());
}

// ---------- ipc ----------
ipcMain.on('interactive', (_e, v) => {
  if (!win || win.isDestroyed()) return;
  if (v) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
});
ipcMain.on('refresh', refreshAll);
ipcMain.handle('get-log-path', logPath);
ipcMain.handle('get-appearance', appearance);
ipcMain.handle('get-settings', () => {
  const all = screen.getAllDisplays();
  const cur = targetDisplay();
  return {
    ...settings.load(),
    displays: all.map((d, i) => ({ id: d.id, index: i + 1, bounds: d.bounds, primary: d.id === screen.getPrimaryDisplay().id })),
    selected: cur.id,
    version: app.getVersion(),
    defaults: settings.defaults,
  };
});
ipcMain.handle('update-settings', (_e, patch) => {
  const allowed = {};
  if (patch.glass) allowed.glass = { ...settings.load().glass, ...patch.glass };
  if (patch.refreshSec !== undefined) allowed.refreshSec = patch.refreshSec;
  if (patch.orbit !== undefined) allowed.orbit = !!patch.orbit;
  const s = settings.save(allowed);
  if (allowed.glass || allowed.orbit !== undefined) pushAppearance();
  if (allowed.refreshSec !== undefined) schedule();
  return s;
});
ipcMain.handle('reset-glass', () => {
  const s = settings.save({ glass: settings.defaults.glass });
  pushAppearance();
  return s.glass;
});
ipcMain.handle('set-display', (_e, id) => setDisplay(id));
ipcMain.handle('set-autostart', (_e, v) => setAutostart(v));
ipcMain.handle('get-accounts', () => accounts.statusAll(states, settings.load().providers));
ipcMain.handle('connect-account', (_e, id) => accounts.connect(id));
ipcMain.handle('update-provider', (_e, id, patch) => {
  if (!byId[id]) return null;
  const cur = settings.load().providers[id] || {};
  const next = { ...cur };
  if (patch.color) next.color = patch.color;
  if (patch.enabled !== undefined) next.enabled = !!patch.enabled;
  settings.save({ providers: { ...settings.load().providers, [id]: next } });
  push();
  return true;
});
ipcMain.handle('set-secret', async (_e, id, value) => {
  const p = byId[id];
  if (!p || !(p.kind === 'token' || p.kind === 'apikey') || !value || !String(value).trim()) return { ok: false, error: 'Empty value' };
  try {
    secrets.set(id, value);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  states[id] = ps.unlink(); // a new key may be a different account: never show the old one's numbers
  await pollProvider(p);
  return { ok: true };
});
ipcMain.handle('clear-secret', async (_e, id) => {
  const p = byId[id];
  if (!p) return false;
  secrets.del(id);
  states[id] = ps.unlink();
  await pollProvider(p);
  return true;
});
const llmList = () => settings.load().llms;
const llmView = (l) => ({ ...l, ...llm.status(l.id), stats: llm.stats(l.id) });
function llmApply() {
  llm.sync(llmList());
  push();
}
ipcMain.handle('get-llms', () => llmList().map(llmView));
ipcMain.handle('llm-add', async (_e, { name, baseUrl }) => {
  const url = String(baseUrl || '').trim();
  if (!/^https?:\/\/[^\s/]+/i.test(url)) return { ok: false, error: 'Enter a full address, e.g. http://localhost:11434' };
  const list = llmList();
  const taken = new Set(list.map((l) => l.port));
  const port = await llm.freePort(8801, taken);
  if (!port) return { ok: false, error: 'No free port' };
  const l = {
    id: 'llm:' + Math.random().toString(36).slice(2, 8),
    name: String(name || '').trim().slice(0, 40) || 'My LLM',
    baseUrl: url.replace(/\/+$/, ''),
    port,
    color: ['#fbbf24', '#fb7185', '#34d399', '#818cf8', '#22d3ee'][list.length % 5],
    enabled: true,
  };
  settings.save({ llms: [...list, l] });
  llmApply();
  return { ok: true };
});
ipcMain.handle('llm-update', (_e, id, patch) => {
  const list = llmList().map((l) => {
    if (l.id !== id) return l;
    const n = { ...l };
    if (typeof patch.name === 'string') n.name = patch.name.trim().slice(0, 40) || l.name;
    if (typeof patch.baseUrl === 'string' && /^https?:\/\/[^\s/]+/i.test(patch.baseUrl.trim())) n.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '');
    if (typeof patch.color === 'string') n.color = patch.color;
    if (patch.enabled !== undefined) n.enabled = !!patch.enabled;
    return n;
  });
  settings.save({ llms: list });
  llmApply();
  return true;
});
ipcMain.handle('llm-remove', (_e, id) => {
  settings.save({ llms: llmList().filter((l) => l.id !== id) });
  llm.forget(id);
  llmApply();
  return true;
});
ipcMain.handle('llm-reset', (_e, id) => {
  llm.reset(id);
  return true;
});
ipcMain.handle('open-external', (_e, url) => {
  if (url === 'https://expoxr.com') shell.openExternal(url); // only our own site
  return true;
});
// Re-detect logins and refresh; cached numbers stay visible (stale) if a provider fails.
ipcMain.handle('recheck', () => Promise.all(PROVIDERS.map(pollProvider)));
ipcMain.on('close-settings', () => {
  settings.save({ firstRunDone: true });
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
});

// ---------- lifecycle ----------
app.on('second-instance', () => openSettings());
app.on('window-all-closed', (e) => e.preventDefault()); // tray app: stay alive

app.whenReady().then(() => {
  migrateLegacy(); // must run before settings.load()
  log('start', { v: app.getVersion(), packaged: app.isPackaged, displays: screen.getAllDisplays().map((d) => d.bounds) });
  const s = settings.load();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!s.autostart });
  let pt = null;
  llm.onChange(() => {
    clearTimeout(pt);
    pt = setTimeout(push, 400);
  });
  llm.sync(s.llms);
  createIsland();
  buildTray();
  if (!s.firstRunDone) openSettings();

  const reflow = () => {
    place();
    buildTray();
  };
  screen.on('display-added', reflow);
  screen.on('display-removed', reflow);
  screen.on('display-metrics-changed', reflow);

  globalShortcut.register('Control+Alt+I', () => win && win.webContents.send('toggle-pin'));

  if (process.env.LIMITLIGHT_DEBUG_SHOT) {
    setTimeout(async () => {
      log('win', { bounds: win.getBounds(), visible: win.isVisible() });
      await win.webContents.executeJavaScript("document.getElementById('island').classList.add('expanded')");
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        require('fs').writeFileSync(process.env.LIMITLIGHT_DEBUG_SHOT, img.toPNG());
        log('shot saved');
        app.quit();
      }, 1500);
    }, 6000);
  }
  refreshAll();
  schedule();
  setInterval(pollTokens, 300000);
  setInterval(activityTick, 3000);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  llm.flush();
  llm.stopAll();
});
