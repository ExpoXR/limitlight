const { app, BrowserWindow, Tray, Menu, screen, globalShortcut, ipcMain, nativeImage, shell, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const settings = require('./src/settings');
const secrets = require('./src/secrets');
const { PROVIDERS, byId } = require('./src/providers');
const { lastLocalActivity, RECENT_MS } = require('./src/activity');
const llm = require('./src/llm');
const localServers = require('./src/local-servers');
const antigravity = require('./src/providers/antigravity');
const { claudeTokens, codexTokens, startOfToday } = require('./src/tokens');
const { claudeHome } = require('./src/claude');
const { codexHome } = require('./src/codex');
const { geminiHome } = require('./src/providers/gemini');
const { resetCaches, pathLookupHealthy, findCli, claudeDir, codexDir } = require('./src/paths');
const accounts = require('./src/accounts');
const ollama = require('./src/ollama');
const { log, logPath, redact, clear: logClear } = require('./src/log');
const backoff = require('./src/backoff');
const ps = require('./src/provider-state');
const { createPoller } = require('./src/poller');
const { v, check, onlyFrom, allowedExternal, SETTINGS_PATCH, PROVIDER_PATCH, LLM_NEW, LLM_PATCH } = require('./src/ipc');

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

// The pill asks for the size its content needs (island-resize); the window is capped to the chosen
// display's work area (never under a top or side taskbar) and centred at its top edge.
let islandSize = { width: W, height: H };
function place() {
  if (!win || win.isDestroyed()) return null;
  const wa = targetDisplay().workArea;
  const width = Math.min(islandSize.width, wa.width);
  const height = Math.min(islandSize.height, wa.height);
  const r = { x: Math.round(wa.x + (wa.width - width) / 2), y: wa.y, width, height };
  const apply = () => {
    if (!win || win.isDestroyed()) return;
    win.setResizable(true); // some platforms ignore setBounds sizes on non-resizable windows
    win.setBounds(r);
    win.setResizable(false);
  };
  apply();
  // Windows quirk: moving between different-DPI displays can resize; apply twice
  setTimeout(apply, 60);
  return r;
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
    webPreferences: { preload: path.join(__dirname, 'preload-island.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.on('console-message', (e) => log.debug('[limitlight console]', e.level, e.message, `${path.basename(e.sourceId || '')}:${e.lineNumber}`));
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
  const light = settings.load().theme === 'light';
  settingsWin = new BrowserWindow({
    width: 940,
    height: 680,
    minWidth: 760,
    minHeight: 560,
    resizable: true,
    minimizable: false,
    maximizable: true,
    autoHideMenuBar: true,
    title: 'LimitLight - Settings',
    backgroundColor: light ? '#e5e5ef' : '#121320', // --ex-page of the limitlight palette: no white flash
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload-settings.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  settingsWin.setMenu(null);
  settingsWin.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') log.warn('[settings console]', e.level, e.message, `${path.basename(e.sourceId || '')}:${e.lineNumber}`);
  });
  settingsWin.webContents.on('render-process-gone', (_e, d) => log.error('[settings] render-process-gone', d));
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.on('closed', () => {
    settingsWin = null;
    // Closed during first-run setup: continue later from the tray, don't pop up at every start.
    const s = settings.load();
    if (!s.firstRunDone && !s.onboarding.dismissedAt) {
      settings.save({ onboarding: { ...s.onboarding, dismissedAt: Date.now() } });
      buildTray();
    }
  });
}

// ---------- tray ----------
function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16, quality: 'best' }));
    tray.setToolTip('LimitLight');
    tray.on('click', () => tray.popUpContextMenu());
  }
  const at = lastRefreshAt && new Date(lastRefreshAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  tray.setToolTip(busy.size ? 'LimitLight - refreshing...' : at ? `LimitLight - updated ${at}` : 'LimitLight');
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
      busy.size ? { label: 'Refreshing...', enabled: false } : { label: 'Refresh now', click: refreshAll },
      { label: 'Pin open / close', accelerator: 'Ctrl+Alt+I', click: () => win && win.webContents.send('toggle-pin', { keyboard: false }) },
      { type: 'separator' },
      { label: 'Display', submenu: displays },
      ...(s.firstRunDone ? [] : [{ label: 'Continue setup...', click: openSettings }]),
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
    tokens: i < 2 ? { today: 1200000, todayNew: 24000, week: 8400000, weekNew: 310000 } : null,
  }));
  // more than the six providers: add fake local LLMs (layout tests with 10+ entries)
  for (let i = PROVIDERS.length; i < n; i++) {
    providers.push({ id: `llm:mock${i}`, name: `Local LLM ${i - PROVIDERS.length + 1} with a long name`, color: '#22d3ee', llm: true, status: 'current', windows: [], plan: 'LLM', counters: { today: 12345 * i, total: 987654 * i, totalIn: 1000, totalOut: 2000 } });
  }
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

// User's pill order (Settings > Appearance); anything not listed keeps its default place after.
function ordered(list) {
  const order = settings.load().order;
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length + list.findIndex((x) => x.id === id));
  return [...list].sort((a, b) => rank(a.id) - rank(b.id));
}

// Models tracked on their own (Settings): one pill entry each, right after their source, id "source#model".
const ZERO = { today: 0, todayIn: 0, todayOut: 0, total: 0, totalIn: 0, totalOut: 0 };
function modelEntries(sourceId, sourceName, tracked, byName) {
  return Object.entries(tracked || {}).map(([name, t]) => ({
    id: `${sourceId}#${name}`, name, plan: sourceName, color: t.color, llm: true, status: 'current', error: null, counters: byName[name] || ZERO,
  }));
}
const llmModels = (l) => modelEntries(l.id, l.name, l.models, Object.fromEntries(llm.stats(l.id).models.map((m) => [m.name, m])));
const providerModels = (p) => modelEntries(p.id, p.name, cfgOf(p).models, (states[p.id] && states[p.id].data && states[p.id].data.models) || {});
// One rule for every source with models (Ollama app, Hermes, each server), "Show on pill" on:
//   grouped        -> the source alone, all its models added up
//   models ticked  -> only those models, each its own entry (the source itself is not shown)
//   nothing ticked -> the source alone
function withModels(list) {
  const s = settings.load();
  return list.flatMap((e) => {
    const l = s.llms.find((x) => x.id === e.id);
    const cfg = l || (byId[e.id] ? cfgOf(byId[e.id]) : null);
    if (settings.displayMode(cfg) === 'source') return [e];
    return l ? llmModels(l) : providerModels(byId[e.id]);
  });
}

function buildState() {
  const mk = mockState();
  if (mk) return mk;
  const shown = PROVIDERS.filter((p) => states[p.id] && states[p.id].status !== 'unlinked' && cfgOf(p).enabled !== false);
  const llms = llmEntries();
  const active = activeIds(shown, llms);
  const providers = withModels([...shown.map((p) => {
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
        // token counters (Hermes): drawn like an own LLM
        ...(s.data && s.data.counters ? { llm: true, counters: s.data.counters } : {}),
      };
    }), ...llms]);
  return {
    providers: ordered(providers),
    // a tracked model lights up with its source (no per-model activity signal)
    active: providers.filter((e) => active.includes(e.id.split('#')[0])).map((e) => e.id),
    updatedAt: Date.now(),
  };
}

let lastActiveKey = '';
function push() {
  const st = buildState();
  lastActiveKey = st.active.join(',');
  log.debug('push', st.providers.map((p) => ({ id: p.id, s: p.status, err: p.error && p.error.code, w: (p.windows || []).map((w) => Math.round(w.pct ?? -1)) })));
  if (win && !win.isDestroyed()) win.webContents.send('usage', st);
}

let tokensDay = 0;
// cheap: only tells the pill which providers are in use right now
function activityTick() {
  if (startOfToday(Date.now()) !== tokensDay) pollTokens(); // local midnight passed: "today" starts over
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

// One poll: link detection, then data unless a rate-limit backoff is still running.
async function pollOnce(p, signal) {
  const linked = !!(await p.isLinked());
  if (!linked) return { linked };
  // 5s slack: a timer due exactly at backoff expiry may fire a moment early.
  if (backoff.remaining(p.id) > 5000) return { linked, skipped: true };
  return { linked, r: await p.fetch({ signal }), now: Date.now() };
}

// Applied only for the newest poll of this provider (the poller drops superseded ones).
function apply(p, { linked, skipped, r, now }) {
  const was = states[p.id] && states[p.id].status !== 'unlinked';
  if (was !== linked) log('[detect]', p.id, linked ? 'linked' : 'unlinked');
  if (!linked) {
    backoff.reset(p.id);
    states[p.id] = ps.unlink();
    return push();
  }
  states[p.id] = ps.linked(states[p.id]);
  if (skipped) return push(); // stale/error status and retryAt stay as they are
  if (r.ok) {
    backoff.ok(p.id);
    trackRise(p.id, r);
    states[p.id] = ps.succeeded(states[p.id], r, now);
  } else {
    const { retryAfterMs, ...error } = r.error;
    if (error.code === 'rate_limited') error.retryAt = now + backoff.fail(p.id, retryAfterMs);
    states[p.id] = ps.failed(states[p.id], error, now);
  }
  saveCacheSoon();
  push();
}

// Last good data and backoff, kept across restarts (provider-cache.json): a restart shows the saved
// numbers at once and waits out the interval instead of hitting a rate-limited endpoint again.
const cacheFile = () => path.join(require('./src/paths').userData(), 'provider-cache.json');
let cacheTimer = null;
function saveCache() {
  clearTimeout(cacheTimer);
  cacheTimer = null;
  const providers = {};
  for (const [id, s] of Object.entries(states)) if (s.data) providers[id] = { data: s.data, dataAt: s.dataAt, fetchedAt: s.fetchedAt };
  try {
    require('./src/storage').write(cacheFile(), { schemaVersion: 1, providers, backoff: backoff.snapshot() });
  } catch (e) {
    log.warn('[cache] save failed', e.code || e.message);
  }
}
const saveCacheSoon = () => cacheTimer || (cacheTimer = setTimeout(saveCache, 2000));
function loadCache() {
  const c = require('./src/storage').read(cacheFile(), {}).value || {};
  backoff.restore(c.backoff);
  for (const [id, saved] of Object.entries(c.providers || {})) {
    if (!byId[id]) continue;
    states[id] = ps.restored(saved);
    // logged out since the last run: drop the saved numbers now, not when the first poll is due
    Promise.resolve(byId[id].isLinked())
      .then((linked) => {
        if (!linked && states[id] && states[id].error && states[id].error.code === 'cached') {
          states[id] = ps.unlink();
          push();
        }
      })
      .catch(() => {});
  }
  return c.providers || {};
}

const pollers = {};
const busy = new Set();
let lastRefreshAt = null;

function setBusy(id, b) {
  const was = busy.size > 0;
  if (b) busy.add(id);
  else busy.delete(id);
  if (!b && !busy.size) lastRefreshAt = Date.now();
  if (was !== busy.size > 0) buildTray();
}

function startPollers(cached = {}) {
  const now = Date.now();
  for (const p of PROVIDERS) {
    pollers[p.id] = createPoller({
      fetch: (signal) => pollOnce(p, signal),
      commit: (res) => apply(p, res),
      // each provider has a floor so network APIs are not hammered
      // and slows down for a while after rate limits (backoff.floor)
      interval: () => Math.max(Math.max(settings.load().refreshSec, p.minSec) * 1000, backoff.floor(p.id)),
      wait: () => backoff.remaining(p.id),
      onBusy: (b) => setBusy(p.id, b),
      onError: (e) => log.warn('[poll] failed', p.id, String(e && e.message)),
    });
    // first poll: right away, unless the last run fetched recently or a backoff is still running
    const last = cached[p.id] && cached[p.id].fetchedAt;
    const interval = Math.max(Math.max(settings.load().refreshSec, p.minSec) * 1000, backoff.floor(p.id));
    pollers[p.id].start(Math.max(0, last ? last + interval - now : 0, backoff.remaining(p.id)));
    // CLI sign-in (or sign-out) shows up within seconds, without "Re-check". The CLIs also rewrite the
    // file on every token refresh: while the numbers are current, those wait for minSec, so they
    // never beat the provider's floor. A running backoff still holds any request back (pollOnce).
    // A running poll may itself have renewed the login: it must not queue a second request.
    if (p.credFile) {
      fs.watchFile(p.credFile, { interval: 3000 }, (cur, prev) => {
        const s = states[p.id];
        const due = !cur.mtimeMs || !s || s.status !== 'current' || Date.now() - (s.fetchedAt || 0) > p.minSec * 1000;
        if (cur.mtimeMs !== prev.mtimeMs && due && !pollers[p.id].busy()) pollers[p.id].refresh();
      });
    }
  }
}

async function pollTokens() {
  try {
    tokensDay = startOfToday(Date.now());
    // Count from the folder each login actually lives in (Windows profile or a running WSL distro).
    const [ch, xh] = await Promise.all([claudeHome(), codexHome()]);
    tokensState.claude = claudeTokens(path.join(ch || claudeDir, 'projects'));
    tokensState.codex = codexTokens(path.join(xh || codexDir, 'sessions'));
    push();
  } catch (e) {
    log.warn('[tokens]', String(e && e.message));
  }
}

// Refresh now / Re-check: every provider once (clicks during a refresh collapse), plus local tokens.
function refreshAll() {
  pollTokens();
  return Promise.all(PROVIDERS.map((p) => pollers[p.id] && pollers[p.id].refresh()));
}

// A new or removed key may be a different account: drop the request in flight and the old numbers.
async function relink(p) {
  pollers[p.id].abort();
  backoff.reset(p.id);
  states[p.id] = ps.unlink();
  push();
  await pollers[p.id].refresh();
}

function appearance() {
  const s = settings.load();
  return { ...s.glass, orbit: s.orbit, idleCircle: s.idleCircle, autoHide: s.autoHide, radius: s.radius, warnPct: s.warnPct, critPct: s.critPct, maxVisible: s.maxVisible, glowAck: s.glowAck };
}
function pushAppearance() {
  if (win && !win.isDestroyed()) win.webContents.send('appearance', appearance());
}

// ---------- ipc ----------
// Each channel belongs to one window. Calls from anywhere else are refused (W9); payloads are checked.
const fromIsland = onlyFrom(() => win);
const fromSettings = onlyFrom(() => settingsWin);
function handle(from, ch, fn) {
  ipcMain.handle(ch, (e, ...a) => {
    try {
      from(e);
    } catch (err) {
      log.warn('[ipc] refused', ch);
      throw err;
    }
    return fn(e, ...a);
  });
}
function listen(from, ch, fn) {
  ipcMain.on(ch, (e, ...a) => {
    try {
      from(e);
    } catch {
      log.warn('[ipc] refused', ch);
      e.returnValue = null;
      return;
    }
    fn(e, ...a);
  });
}
const providerId = (id) => check((x) => typeof x === 'string' && Object.prototype.hasOwnProperty.call(byId, x), id, 'provider');
const llmId = (id) => check((x) => typeof x === 'string' && llmList().some((l) => l.id === x), id, 'LLM');

// --- pill window
listen(fromIsland, 'interactive', (_e, on) => {
  if (!win || win.isDestroyed()) return;
  if (on) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
});
handle(fromIsland, 'island-resize', (_e, size) => {
  check(v.shape({ width: v.num(1, 20000), height: v.num(1, 20000) }), size, 'size');
  islandSize = { width: Math.round(Math.max(200, size.width)), height: Math.round(Math.max(60, size.height)) };
  const r = place();
  return r ? { width: r.width, height: r.height } : islandSize;
});
listen(fromIsland, 'island-keyboard', (_e, on) => {
  if (!win || win.isDestroyed()) return;
  win.setFocusable(!!on);
  if (on) win.focus();
});
handle(fromIsland, 'get-appearance', appearance);

// --- settings window
handle(fromSettings, 'open-log-folder', () => shell.openPath(path.dirname(logPath())));
// Support summary: versions, displays, status codes. Never secrets, request bodies, paths or hosts.
handle(fromSettings, 'get-diagnostics', async () => {
  const now = Date.now();
  const mins = (t) => (t ? Math.round((now - t) / 60000) : null);
  const s = settings.load();
  // Where a CLI's login was found, never the path itself: native (Windows profile) | wsl | cli (kept by the CLI) | none.
  const homeFn = { claude: claudeHome, codex: codexHome, gemini: geminiHome };
  const classify = (home) => (!home ? 'none' : /^\\\\wsl/i.test(home) ? 'wsl' : 'native');
  const d = {
    app: 'LimitLight',
    version: app.getVersion(),
    electron: process.versions.electron,
    os: `${os.platform()} ${os.release()} ${os.arch()}`,
    packaged: app.isPackaged,
    refreshSec: s.refreshSec,
    pathLookup: pathLookupHealthy() ? 'ok' : 'failed',
    settingsRecovered: settings.wasRecovered(),
    displays: screen.getAllDisplays().map((x) => ({ bounds: x.bounds, workArea: x.workArea, scale: x.scaleFactor, selected: x.id === targetDisplay().id })),
    providers: await Promise.all(PROVIDERS.map(async (p) => {
      const st = states[p.id] || ps.initial();
      return {
        id: p.id,
        status: st.status,
        error: st.error ? st.error.code : null,
        dataAgeMin: mins(st.dataAt),
        retryAt: st.error && st.error.retryAt ? new Date(st.error.retryAt).toISOString() : null,
        calmFloorSec: Math.round(backoff.floor(p.id) / 1000),
        enabled: cfgOf(p).enabled !== false,
        ...(p.kind === 'cli' ? { cli: (await findCli(p.cli)) ? 'found' : 'missing', login: homeFn[p.id] ? classify(await homeFn[p.id]()) : (await p.isLinked()) ? 'cli' : 'none' } : {}),
      };
    })),
    llms: s.llms.map((l) => {
      let upstream = 'invalid';
      try {
        const u = new URL(l.baseUrl);
        upstream = `${u.protocol}//${/^(localhost|127\.|\[::1\])/.test(u.host) ? 'local' : 'remote'}`;
      } catch {}
      return { port: l.port, enabled: l.enabled, upstream, takeover: !!l.takeover, error: llm.status(l.id).error || null };
    }),
    generatedAt: new Date(now).toISOString(),
  };
  return redact(JSON.stringify(d, null, 2));
});
handle(fromSettings, 'get-settings', () => {
  const all = screen.getAllDisplays();
  const cur = targetDisplay();
  return {
    ...settings.load(),
    displays: all.map((d, i) => ({ id: d.id, index: i + 1, bounds: d.bounds, primary: d.id === screen.getPrimaryDisplay().id })),
    selected: cur.id,
    version: app.getVersion(),
    defaults: settings.defaults,
    llmPalette: LLM_PALETTE,
    recovered: settings.wasRecovered(),
  };
});
handle(fromSettings, 'update-settings', (_e, patch) => {
  check(SETTINGS_PATCH, patch, 'settings change');
  const allowed = {};
  if (patch.glass) allowed.glass = { ...settings.load().glass, ...patch.glass };
  if (patch.refreshSec !== undefined) allowed.refreshSec = patch.refreshSec;
  if (patch.orbit !== undefined) allowed.orbit = !!patch.orbit;
  if (patch.idleCircle !== undefined) allowed.idleCircle = patch.idleCircle;
  if (patch.autoHide !== undefined) allowed.autoHide = patch.autoHide;
  if (patch.radius !== undefined) allowed.radius = Number(patch.radius);
  if (patch.llmIdleSec !== undefined) allowed.llmIdleSec = Number(patch.llmIdleSec);
  if (patch.theme !== undefined) allowed.theme = patch.theme;
  if (patch.warnPct !== undefined) allowed.warnPct = Number(patch.warnPct);
  if (patch.critPct !== undefined) allowed.critPct = Number(patch.critPct);
  if (patch.glowAck !== undefined) allowed.glowAck = { ...settings.load().glowAck, ...patch.glowAck };
  if (patch.maxVisible !== undefined) allowed.maxVisible = Number(patch.maxVisible);
  if (Array.isArray(patch.order)) allowed.order = patch.order;
  if (patch.onboardingStep !== undefined) allowed.onboarding = { ...settings.load().onboarding, step: Number(patch.onboardingStep) };
  const s = settings.save(allowed);
  if (allowed.glass || ['orbit', 'idleCircle', 'autoHide', 'radius', 'warnPct', 'critPct', 'maxVisible', 'glowAck'].some((k) => allowed[k] !== undefined)) pushAppearance();
  if (allowed.order) push();
  if (allowed.refreshSec !== undefined) Object.values(pollers).forEach((x) => x.reschedule());
  if (allowed.llmIdleSec !== undefined) llmApply();
  return s;
});
handle(fromSettings, 'reset-glass', () => {
  const s = settings.save({ glass: settings.defaults.glass, radius: settings.defaults.radius });
  pushAppearance();
  return s.glass;
});
handle(fromSettings, 'set-display', (_e, id) => setDisplay(check((x) => screen.getAllDisplays().some((d) => d.id === x), id, 'display')));
handle(fromSettings, 'set-autostart', (_e, on) => setAutostart(check(v.bool, on, 'switch')));
handle(fromSettings, 'get-accounts', async () => {
  const rows = await accounts.statusAll(states, settings.load().providers, tokensState);
  // a sign-in without a watched file (Antigravity, gh, Cursor): fetch now, not at the next poll
  for (const r of rows) if (r.state !== 'unlinked' && r.status === 'unlinked' && pollers[r.id] && !pollers[r.id].busy()) pollers[r.id].refresh();
  return rows;
});
handle(fromSettings, 'connect-account', (_e, id) => accounts.connect(providerId(id)));
handle(fromSettings, 'update-provider', (_e, id, patch) => {
  providerId(id);
  check(PROVIDER_PATCH, patch, 'account change');
  const cur = settings.load().providers[id] || {};
  const next = { ...cur };
  if (patch.color) next.color = patch.color;
  if (patch.enabled !== undefined) next.enabled = !!patch.enabled;
  if (patch.models) next.models = patch.models;
  if (patch.group !== undefined) next.group = !!patch.group;
  settings.save({ providers: { ...settings.load().providers, [id]: next } });
  push();
  return true;
});
handle(fromSettings, 'set-secret', async (_e, id, value) => {
  const p = byId[providerId(id)];
  check(v.str(4096), value, 'key');
  if (!p || !(p.kind === 'token' || p.kind === 'apikey') || !value || !String(value).trim()) return { ok: false, error: 'Empty value' };
  value = String(value).trim();
  if (p.keyPattern && !p.keyPattern.test(value)) return { ok: false, error: p.keyHint };
  try {
    secrets.set(id, value);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  await relink(p);
  return { ok: true };
});
handle(fromSettings, 'clear-secret', async (_e, id) => {
  const p = byId[providerId(id)];
  if (!p) return false;
  secrets.del(id);
  await relink(p);
  return true;
});
const llmList = () => settings.load().llms;
const tokenKey = (id) => `llm-token:${id}`;
const llmView = (l) => ({
  ...l,
  ...llm.status(l.id),
  stats: llm.stats(l.id),
  token: l.requireToken ? secrets.get(tokenKey(l.id)) : null,
  canTakeover: ollama.installed() && (l.takeover || ollama.isUsual(l.baseUrl)),
});
// Same server: loopback hosts (localhost, 127.0.0.1, ::1) are one machine. Pure.
function sameServer(a, b) {
  try {
    const [x, y] = [new URL(a), new URL(b)];
    const lo = (u) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname);
    return lo(x) && lo(y) ? x.port === y.port : x.origin === y.origin;
  } catch {
    return false;
  }
}
function llmApply() {
  llm.limits.idleMs = settings.load().llmIdleSec * 1000;
  llm.sync(llmList().map((l) => ({ ...l, token: l.requireToken ? secrets.get(tokenKey(l.id)) : null })));
  push();
}
// Default colours for new LLMs, in turn; the Add form offers the next one and the user may change it.
const LLM_PALETTE = ['#fbbf24', '#fb7185', '#34d399', '#818cf8', '#22d3ee'];
const REMOTE_WARNING = 'This server is not on this PC: your requests (and any API key your app sends) travel over the network to it.';
handle(fromSettings, 'get-llms', () => llmList().map(llmView));
// Models installed on a source's server: an LLM entry's own server, or local Ollama for the Ollama app
// (where "count every app" moved it, if it did).
handle(fromSettings, 'list-models', async (_e, sourceId) => {
  check(v.str(200), sourceId, 'source');
  if (sourceId === 'ollama') {
    const moved = llmList().find((l) => l.takeover);
    return localServers.listModels(moved ? moved.baseUrl : `http://127.0.0.1:${ollama.USUAL_PORT}`);
  }
  if (byId[sourceId]) return []; // other apps (Hermes): their models come from what they used
  const l = llmList().find((x) => x.id === llmId(sourceId));
  return l ? localServers.listModels(l.baseUrl) : [];
});
// Servers on this PC and their models (src/local-servers.js), marked when an LLM entry already uses them.
handle(fromSettings, 'llm-detect', async () =>
  (await localServers.detect(llmList().map((l) => l.port))).map((s) => ({ ...s, added: llmList().some((l) => sameServer(l.baseUrl, s.baseUrl) || (l.takeover && s.name === 'Ollama')) })));
// "Count every app" (Ollama only): see src/ollama.js. Changes the user's OLLAMA_HOST and restarts Ollama.
handle(fromSettings, 'llm-takeover', async (_e, id, on) => {
  llmId(id);
  check(v.bool, on, 'switch');
  const l = llmList().find((x) => x.id === id);
  if (!l || !!l.takeover === on) return { ok: true };
  if (!ollama.installed()) return { ok: false, error: 'This needs the Ollama app installed on this PC.' };
  if (on && !ollama.isUsual(l.baseUrl)) return { ok: false, error: 'Only for Ollama on its usual address, http://localhost:11434.' };
  if (on && ollama.foreignHost()) return { ok: false, error: `Ollama already has its own address (OLLAMA_HOST=${ollama.foreignHost()}). LimitLight leaves it alone.` };
  if (on && llmList().some((x) => x.port === ollama.USUAL_PORT)) return { ok: false, error: `Another LLM already uses port ${ollama.USUAL_PORT}.` };
  const port = on ? ollama.USUAL_PORT : await llm.freePort(8801, new Set(llmList().map((x) => x.port).filter((p) => p !== l.port)));
  const patch = on ? { baseUrl: ollama.MOVED_URL, port, takeover: true } : { baseUrl: `http://localhost:${ollama.USUAL_PORT}`, port, takeover: false };
  const r = await ollama.move(on, () => {
    settings.save({ llms: llmList().map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    llmApply();
  });
  log('[ollama] count every app', on ? 'on' : 'off', r.ok ? 'ok' : r.error);
  return r;
});
handle(fromSettings, 'llm-add', async (_e, body) => {
  const { name, baseUrl, color, models } = check(LLM_NEW, body, 'LLM');
  const list = llmList();
  const taken = new Set(list.map((l) => l.port));
  const port = await llm.freePort(8801, taken);
  if (!port) return { ok: false, error: 'No free port' };
  const v = llm.validateTarget(baseUrl, [...taken, port]);
  if (!v.ok) return v;
  const l = {
    id: 'llm:' + crypto.randomUUID(),
    name: String(name || '').trim().slice(0, 40) || 'My LLM',
    baseUrl: v.baseUrl,
    port,
    color: color || LLM_PALETTE[list.length % LLM_PALETTE.length],
    enabled: true,
    requireToken: false,
    models: models || {},
  };
  settings.save({ llms: [...list, l] });
  llmApply();
  return { ok: true, id: l.id, warning: v.remote ? REMOTE_WARNING : null };
});
handle(fromSettings, 'llm-update', (_e, id, patch) => {
  llmId(id);
  check(LLM_PATCH, patch, 'LLM change');
  let result = { ok: true };
  const list = llmList().map((l) => {
    if (l.id !== id) return l;
    const n = { ...l };
    if (typeof patch.name === 'string') n.name = patch.name.trim().slice(0, 40) || l.name;
    if (typeof patch.baseUrl === 'string') {
      const v = llm.validateTarget(patch.baseUrl, llmList().map((x) => x.port));
      if (v.ok) {
        n.baseUrl = v.baseUrl;
        if (v.remote) result.warning = REMOTE_WARNING;
      } else result = v;
    }
    if (typeof patch.color === 'string') n.color = patch.color;
    if (patch.enabled !== undefined) n.enabled = !!patch.enabled;
    if (patch.models) n.models = patch.models;
    if (patch.group !== undefined) n.group = !!patch.group;
    return n;
  });
  if (!result.ok) return result;
  settings.save({ llms: list });
  llmApply();
  return result;
});
// Access token for this LLM's local address: lets browser apps in, and keeps other local programs out.
handle(fromSettings, 'llm-token', (_e, id, on) => {
  llmId(id);
  check(v.bool, on, 'switch');
  const l = llmList().find((x) => x.id === id);
  if (!l) return { ok: false, error: 'Unknown LLM' };
  try {
    if (on) secrets.set(tokenKey(id), crypto.randomBytes(24).toString('base64url'));
    else secrets.del(tokenKey(id));
  } catch (e) {
    return { ok: false, error: e.message };
  }
  settings.save({ llms: llmList().map((x) => (x.id === id ? { ...x, requireToken: !!on } : x)) });
  llmApply();
  return { ok: true };
});
// Remove with a 10 s undo window: the proxy stops at once, the counters go when the window closes.
const removedLlms = new Map(); // id -> { config, timer }
handle(fromSettings, 'llm-remove', async (_e, id) => {
  llmId(id);
  let config = llmList().find((l) => l.id === id);
  if (!config) return { ok: false };
  const drop = () => {
    settings.save({ llms: llmList().filter((l) => l.id !== id) });
    llmApply();
  };
  if (config.takeover) {
    // Ollama goes back to its usual port first, or every app would lose it; undo re-adds a plain entry
    const port = await llm.freePort(8801, new Set(llmList().map((x) => x.port)));
    config = { ...config, baseUrl: `http://localhost:${ollama.USUAL_PORT}`, port, takeover: false };
    await ollama.move(false, drop);
  } else drop();
  const timer = setTimeout(() => {
    removedLlms.delete(id);
    llm.dropUsage(id);
    secrets.del(tokenKey(id));
  }, 10000);
  removedLlms.set(id, { config, timer });
  return { ok: true, undoMs: 10000 };
});
handle(fromSettings, 'llm-restore', (_e, id) => {
  check((x) => typeof x === 'string' && removedLlms.has(x), id, 'LLM');
  const r = removedLlms.get(id);
  if (!r) return { ok: false };
  clearTimeout(r.timer);
  removedLlms.delete(id);
  settings.save({ llms: [...llmList(), r.config] });
  llmApply();
  return { ok: true };
});
handle(fromSettings, 'llm-reset', (_e, id) => {
  llmId(id);
  llm.reset(id);
  return true;
});
handle(fromSettings, 'llm-test', async (_e, id) => {
  llmId(id);
  const l = llmList().find((x) => x.id === id);
  return l ? llm.testUpstream(l.baseUrl) : { ok: false, detail: 'Unknown LLM' };
});
handle(fromSettings, 'open-external', (_e, url) => {
  if (allowedExternal(url)) shell.openExternal(url); // exact allowlist: only our own site
  return true;
});
// Re-detect logins and refresh; cached numbers stay visible (stale) if a provider fails. Clearing
// the caches first means a just-installed CLI or a just-finished WSL sign-in shows up at once.
handle(fromSettings, 'recheck', () => {
  resetCaches();
  antigravity.forgetLogin();
  return refreshAll().then(() => undefined);
});
listen(fromSettings, 'close-settings', () => {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
});
// First-run setup is complete only when the user presses Finish.
handle(fromSettings, 'finish-onboarding', () => {
  settings.save({ firstRunDone: true, onboarding: { step: 0, dismissedAt: null } });
  buildTray();
  return true;
});
// Synchronous so settings.html can set its theme before the first paint (renderer/theme.js).
listen(fromSettings, 'theme-sync', (e) => (e.returnValue = settings.load().theme));
handle(fromSettings, 'clear-log', () => {
  logClear();
  log('log cleared from Settings');
  return true;
});
// Refresh tab: effective interval and next poll per provider.
handle(fromSettings, 'get-schedule', () =>
  PROVIDERS.filter((p) => states[p.id] && states[p.id].status !== 'unlinked').map((p) => ({
    id: p.id,
    name: p.name,
    enabled: cfgOf(p).enabled !== false,
    minSec: p.minSec,
    effectiveSec: Math.round(Math.max(Math.max(settings.load().refreshSec, p.minSec) * 1000, backoff.floor(p.id)) / 1000),
    calm: backoff.floor(p.id) > 0,
    retryAt: backoff.remaining(p.id) ? Date.now() + backoff.remaining(p.id) : null,
    nextAt: pollers[p.id] ? pollers[p.id].nextAt() : null,
    busy: pollers[p.id] ? pollers[p.id].busy() : false,
  })));

// ---------- lifecycle ----------
// No window may navigate away from its local page or open new windows (W9).
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (e, url) => {
    e.preventDefault();
    log.warn('[nav] blocked', url.slice(0, 80));
  });
  wc.on('will-redirect', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-attach-webview', (e) => e.preventDefault());
});
app.on('second-instance', () => openSettings());
app.on('window-all-closed', (e) => e.preventDefault()); // tray app: stay alive

app.whenReady().then(() => {
  log('start', { v: app.getVersion(), packaged: app.isPackaged, displays: screen.getAllDisplays().map((d) => d.bounds) });
  const s = settings.load();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!s.autostart });
  let pt = null;
  llm.onChange(() => {
    clearTimeout(pt);
    pt = setTimeout(push, 400);
  });
  llmApply();
  createIsland();
  buildTray();
  if (!s.firstRunDone && !s.onboarding.dismissedAt) openSettings();

  const reflow = () => {
    place();
    buildTray();
  };
  screen.on('display-added', reflow);
  screen.on('display-removed', reflow);
  screen.on('display-metrics-changed', reflow);

  // keyboard: the pill may take focus while pinned, so screen readers and Escape work (W8)
  globalShortcut.register('Control+Alt+I', () => win && win.webContents.send('toggle-pin', { keyboard: true }));

  // Screenshots of every Settings tab (or every setup step) into a folder, then quit. For reviews/CI.
  if (process.env.LIMITLIGHT_DEBUG_SETTINGS_SHOT) {
    const dir = process.env.LIMITLIGHT_DEBUG_SETTINGS_SHOT;
    require('fs').mkdirSync(dir, { recursive: true });
    openSettings();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    settingsWin.webContents.once('did-finish-load', async () => {
      await wait(1500);
      const js = (code) => settingsWin.webContents.executeJavaScript(code);
      if (process.env.LIMITLIGHT_DEBUG_EVAL) log('[eval]', await js(process.env.LIMITLIGHT_DEBUG_EVAL));
      const shot = async (name) => require('fs').writeFileSync(path.join(dir, name + '.png'), (await settingsWin.webContents.capturePage()).toPNG());
      if (await js("document.getElementById('steps').hidden")) {
        for (const t of ['display', 'appearance', 'accounts', 'llms', 'refresh', 'about']) {
          await js(`document.getElementById('tab-${t}').click()`);
          await wait(700);
          await shot('settings-' + t);
        }
      } else {
        for (let i = 1; i <= 5; i++) {
          await shot('setup-' + i);
          await js("document.getElementById('next').click()");
          await wait(700);
        }
      }
      app.quit();
    });
  }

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
  startPollers(loadCache());
  pollTokens();
  setInterval(pollTokens, 300000);
  // After sleep: one refresh now; the pollers' own timers never fire a backlog.
  powerMonitor.on('resume', () => {
    log('resume');
    refreshAll();
  });
  setInterval(activityTick, 3000);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  PROVIDERS.forEach((p) => p.credFile && fs.unwatchFile(p.credFile));
  Object.values(pollers).forEach((x) => x.stop());
  saveCache();
  llm.flush();
  llm.stopAll();
});
