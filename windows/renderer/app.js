const pill = document.getElementById('island');
const miniBox = document.getElementById('mini');
const fullBox = document.getElementById('full');
const emptyBox = document.getElementById('empty');
const loneDot = document.getElementById('lone');
const edge = document.getElementById('edge');

let state = null;
let activeIds = [];
let orbitOn = true;
let idleCircle = false;
let resting = true; // no AI has worked for IDLE_MS
let idleTimer = null;
let pinned = false;
let hover = false;
let leaveTimer = null;
let warnPct = 80;
let critPct = 95;
let maxVisible = 6;
let glowAck = { hover: true, open: true, afterSec: 0 };
let acked = new Set(); // warning keys the user has seen (renderer/glow.js)
let activeKeys = new Map();
let ackTimer = null;

// ---------- appearance ----------
function applyAppearance(a) {
  if (!a) return;
  const n = parseInt(a.color.slice(1), 16);
  const r = document.documentElement.style;
  r.setProperty('--glass-rgb', `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`);
  r.setProperty('--glass-a', String(a.alpha));
  const m = parseInt((a.rim || '#ffffff').slice(1), 16);
  r.setProperty('--rim-rgb', `${(m >> 16) & 255}, ${(m >> 8) & 255}, ${m & 255}`);
  const rad = Number.isFinite(a.radius) ? a.radius : 20;
  r.setProperty('--r', rad + 'px'); // collapsed; CSS caps it at half the pill height anyway
  r.setProperty('--re', Math.round(rad * 1.5) + 'px'); // expanded panel
  orbitOn = a.orbit !== false;
  idleCircle = a.idleCircle === true;
  pill.classList.toggle('tuck', a.autoHide === true);
  edge.hidden = a.autoHide !== true;
  if (Number.isFinite(a.warnPct)) warnPct = a.warnPct;
  if (Number.isFinite(a.critPct)) critPct = a.critPct;
  if (a.glowAck) glowAck = a.glowAck;
  if (Number.isFinite(a.maxVisible) && a.maxVisible !== maxVisible) {
    maxVisible = a.maxVisible;
    builtKey = ''; // collapsed layout depends on it
  }
  render();
}
window.island.getAppearance().then(applyAppearance);
window.island.onAppearance(applyAppearance);

// ---------- helpers ----------
const lvl = (p) => (p >= critPct ? 'lvl-crit' : p >= warnPct ? 'lvl-warn' : '');
const LV = ['lvl-warn', 'lvl-crit'];

function setLvl(el, cls) {
  LV.forEach((c) => el.classList.remove(c));
  if (cls) el.classList.add(cls);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function fmtReset(ts) {
  if (!ts) return '';
  let m = Math.max(0, Math.round((ts - Date.now()) / 60000));
  if (m < 1) return 'resets <1m';
  const d = Math.floor(m / 1440);
  m -= d * 1440;
  const h = Math.floor(m / 60);
  m -= h * 60;
  return 'resets in ' + (d ? `${d}d ${h}h` : h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`);
}

function fmtAgo(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

const worstPct = (p) => Math.max(-1, ...(p.windows || []).map((w) => (typeof w.pct === 'number' ? w.pct : -1)));
// Limit level as icon + words, so it never depends on colour alone.
function levelText(p) {
  const w = worstPct(p);
  return w >= critPct ? '\u25a0 Critical' : w >= warnPct ? '\u25b2 Nearing limit' : '';
}

// Header marker: always text, never colour alone.
function statusText(p) {
  const e = p.error || {};
  if (p.status === 'current') return levelText(p);
  if (p.status === 'loading') return 'Loading...';
  if (p.status === 'error') return e.message || 'Error';
  if (p.status !== 'stale') return '';
  if (e.code === 'cached') return `Saved from last run - updated ${p.dataAt ? fmtAgo(p.dataAt) : '?'}, refreshing soon`;
  const retry = e.retryAt && e.retryAt > Date.now() ? `, retry ${fmtReset(e.retryAt).replace('resets ', '')}` : '';
  return `Stale: ${e.message || 'update failed'}${retry} - updated ${p.dataAt ? fmtAgo(p.dataAt) : '?'}`;
}

const hasData = (p) => p.status === 'current' || p.status === 'stale';

function fmtTok(n) {
  if (n == null) return '--';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'k';
  return String(n);
}

const sessionWin = (p) => (p.windows || []).find((w) => w.session) || (p.windows || [])[0] || null;

// ---------- build / update ----------
let builtKey = '';

function structureKey(list) {
  return list.map((p) => `${p.id}:${p.llm ? 'llm' : ''}:${(p.windows || []).map((w) => w.label).join('/')}:${p.tokens ? 't' : ''}`).join('|');
}

function build(list) {
  miniBox.textContent = '';
  fullBox.textContent = '';
  list.forEach((p, i) => {
    const m = el('div', 'm');
    m.hidden = i >= maxVisible; // collapsed pill: first N (user order), then "+N"
    m.dataset.id = p.id;
    m.append(el('i', 'dot'), el('b', null, '--'));
    miniBox.append(m);

    const sec = el('section', 'prov');
    sec.dataset.id = p.id;
    const head = el('header');
    head.append(el('i', 'dot'), el('span', 'name', p.name), el('span', 'plan'));
    head.title = p.name; // full name when it is cut
    sec.append(head, el('div', 'err')); // status line under the name, never squeezing it
    if (p.llm) {
      const big = el('div', 'bigtok');
      big.append(el('b', 'today', '0'), el('span', null, ' tokens today'));
      const sub = el('div', 'tok');
      sub.append(document.createTextNode('Total '), el('b', 'total', '0'), document.createTextNode('  /  in '), el('b', 'tin', '0'), document.createTextNode(' / out '), el('b', 'tout', '0'));
      sec.append(big, sub);
      fullBox.append(sec);
      return;
    }
    for (const w of p.windows && p.windows.length ? p.windows : [{ label: '' }]) {
      const row = el('div', 'row');
      row.dataset.label = w.label;
      const bar = el('div', 'bar');
      bar.append(el('u'));
      row.append(el('label', null, w.label), bar, el('b', 'pct', '--'), el('em', 'reset'));
      sec.append(row);
    }
    if (p.tokens) {
      const t = el('div', 'tok', 'Today ');
      t.append(el('b', 'today', '--'), document.createTextNode(' processed \u00b7 '), el('b', 'new', '--'), document.createTextNode(' new'));
      sec.append(t);
    }
    fullBox.append(sec);
  });
  if (list.length > maxVisible) {
    const more = el('div', 'm more', `+${list.length - maxVisible}`);
    more.title = `${list.length - maxVisible} more - hover to see all`;
    miniBox.append(more);
  }
}

function layout(n) {
  const r = document.documentElement.style; // the pill and #edge both use these
  if (!n) {
    r.setProperty('--cw', '170px');
    r.setProperty('--ew', '250px');
    r.setProperty('--eh', '76px');
    return;
  }
  const cols = Math.min(n, 3);
  const rows = Math.ceil(n / 3);
  r.setProperty('--cols', String(cols));
  const shown = Math.min(n, maxVisible) + (n > maxVisible ? 0.6 : 0);
  r.setProperty('--cw', Math.max(130, 44 + shown * 74) + 'px');
  r.setProperty('--ew', 36 + cols * 205 + (cols - 1) * 18 + 'px');
  r.setProperty('--eh', 32 + rows * 148 + (rows - 1) * 16 + 'px');
}

function updateProvider(p) {
  const sec = fullBox.querySelector(`[data-id="${CSS.escape(p.id)}"]`); // model names are free text
  const mini = miniBox.querySelector(`[data-id="${CSS.escape(p.id)}"]`);
  if (!sec || !mini) return;
  const ok = hasData(p);
  sec.style.setProperty('--c', p.color);
  mini.style.setProperty('--c', p.color);
  sec.classList.toggle('off', !ok);
  sec.classList.toggle('stale', p.status === 'stale');
  mini.classList.toggle('off', !ok);
  mini.classList.toggle('stale', p.status === 'stale');
  const st = statusText(p);
  const errEl = sec.querySelector('.err');
  errEl.textContent = st;
  errEl.title = st;
  errEl.classList.toggle('lvl-crit', p.status === 'current' && worstPct(p) >= critPct);
  mini.title = `${p.name}${st ? ` - ${st}` : ''}`;
  summaries[p.id] = summaryOf(p, st);
  sec.querySelector('.plan').textContent = ok && p.plan ? p.plan : '';
  sec.querySelector('header').title = ok && p.plan ? `${p.name} - ${p.plan}` : p.name;
  if (p.llm) {
    const c = p.counters || {};
    sec.querySelector('.today').textContent = (c.todayEst ? '~' : '') + fmtTok(c.today || 0);
    sec.querySelector('.total').textContent = (c.totalEst ? '~' : '') + fmtTok(c.total || 0);
    sec.querySelector('.tin').textContent = fmtTok(c.totalIn || 0);
    sec.querySelector('.tout').textContent = fmtTok(c.totalOut || 0);
    mini.querySelector('b').textContent = (c.todayEst ? '~' : '') + fmtTok(c.today || 0) + ' tok';
    setLvl(mini, '');
    return;
  }
  const tok = sec.querySelector('.tok');
  if (tok && p.tokens) {
    const t = p.tokens;
    tok.querySelector('.today').textContent = fmtTok(t.today);
    tok.querySelector('.new').textContent = fmtTok(t.todayNew);
    tok.title = `Today: ${fmtTok(t.today)} processed, ${fmtTok(t.todayNew)} new (without prompt-cache reads)\n`
      + `Last 7 days (rolling): ${fmtTok(t.week)} processed, ${fmtTok(t.weekNew)} new`;
  }

  for (const row of sec.querySelectorAll('.row')) {
    const w = ok ? (p.windows || []).find((x) => x.label === row.dataset.label) : null;
    const pct = w && typeof w.pct === 'number' ? w.pct : null;
    row.querySelector('.pct').textContent = pct == null ? '--' : Math.round(pct) + '%';
    row.querySelector('.bar u').style.width = pct == null ? '0%' : Math.min(100, pct) + '%';
    const rs = row.querySelector('.reset');
    const reset = w ? fmtReset(w.resetsAt) : '';
    rs.textContent = [w && w.note, reset].filter(Boolean).join(' - ');
    setLvl(row, pct == null ? '' : lvl(pct));
  }

  const sw = ok ? sessionWin(p) : null;
  const b = mini.querySelector('b');
  b.textContent = sw && typeof sw.pct === 'number' ? Math.round(sw.pct) + '%' : sw ? '*' : '--';
  setLvl(mini, sw && typeof sw.pct === 'number' ? lvl(sw.pct) : '');
}

function render() {
  if (!state) return;
  const list = state.providers || [];
  const key = structureKey(list);
  if (key !== builtKey) {
    builtKey = key;
    build(list);
    layout(list.length);
  }
  emptyBox.hidden = list.length > 0;
  list.forEach(updateProvider);

  applyGlow(list);
  // the circle's only sign: a plain dot, or the level's own shape (never colour alone)
  const worst = Math.max(-1, ...list.filter(hasData).map(worstPct));
  loneDot.className = `lone ${lvl(worst)}`;
  loneDot.textContent = worst >= critPct ? '\u25a0' : worst >= warnPct ? '\u25b2' : '\u25cf';
  for (const id of Object.keys(summaries)) if (!list.some((p) => p.id === id)) delete summaries[id];
  applyOrbit();
  fit();
}

// ---------- warning glow (acknowledged by hover / opening / timer, Settings > Appearance) ----------
function applyGlow(list) {
  activeKeys = window.LimitGlow.keys(list, warnPct, critPct);
  acked = window.LimitGlow.prune(acked, activeKeys);
  const lvl = window.LimitGlow.level(activeKeys, acked);
  pill.classList.toggle('glow-warn', lvl === 'warn');
  pill.classList.toggle('glow-crit', lvl === 'crit');
  if (lvl && glowAck.afterSec > 0 && !ackTimer) ackTimer = setTimeout(acknowledge, glowAck.afterSec * 1000);
  if (!lvl && ackTimer) {
    clearTimeout(ackTimer);
    ackTimer = null;
  }
}
function acknowledge() {
  clearTimeout(ackTimer);
  ackTimer = null;
  acked = new Set(activeKeys.keys());
  if (state) applyGlow(state.providers || []);
}

// ---------- size (W8) ----------
// The open panel is laid out at its final width even while hidden, so its real height can be measured.
// The window is asked for exactly that (plus the shadow); if the screen is too small, the panel scrolls.
const TOP = 6;
const SHADOW = 34;
let asked = '';
let maxPanel = Infinity;
async function fit() {
  const cs = getComputedStyle(pill);
  const ew = parseFloat(cs.getPropertyValue('--ew')) || 250;
  const cw = parseFloat(cs.getPropertyValue('--cw')) || 170;
  const need = state && state.providers && state.providers.length ? fullBox.scrollHeight : 76;
  const want = { w: Math.ceil(Math.max(ew, cw) + SHADOW * 2), h: Math.ceil(TOP + need + SHADOW) };
  const key = `${want.w}x${want.h}`;
  if (key !== asked) {
    asked = key;
    const got = await window.island.resize(want.w, want.h);
    maxPanel = Math.max(80, got.height - TOP - SHADOW);
  }
  pill.style.setProperty('--eh', Math.min(need, maxPanel) + 'px');
  pill.style.setProperty('--eh-max', maxPanel + 'px');
  pill.classList.toggle('scrolls', need > maxPanel);
}

// ---------- accessible summary ----------
const summaries = {};
let inUseText = '';
function summaryOf(p, st) {
  if (p.llm) return `${p.name}: ${fmtTok((p.counters || {}).today || 0)} tokens today`;
  const ws = (p.windows || []).filter((w) => typeof w.pct === 'number').map((w) => `${w.label} ${Math.round(w.pct)}%`);
  return `${p.name}: ${ws.length ? ws.join(', ') : 'no data'}${st ? ` (${st.replace(/^[\u25a0\u25b2] /, '')})` : ''}`;
}
function applyLabel() {
  const parts = Object.values(summaries);
  pill.setAttribute('aria-label', ['LimitLight usage', ...parts, inUseText].filter(Boolean).join('. '));
}

// ---------- orbit animation ----------
// One light runs round the border with a trail made of every active AI's colour, in pill order:
// the first AI right behind the white head, then the 2nd, 3rd, ... The trail grows with the count.
function orbitStops(colors) {
  const head = 355;
  const start = 360 - Math.min(70 + 45 * colors.length, 300);
  const step = (head - start) / colors.length;
  const trail = colors
    .slice()
    .reverse() // gradient runs tail -> head, so the last AI comes first
    .map((c, i) => `${c} ${Math.round(start + step * (i + 1))}deg`);
  return ['transparent 0deg', `transparent ${start}deg`, ...trail, '#fff 360deg'].join(', ');
}

let orbitKey = '';
function applyOrbit() {
  const list = (state && state.providers) || [];
  const on = list.filter((p) => activeIds.includes(p.id));
  const orbiting = orbitOn && on.length > 0;
  pill.classList.toggle('orbiting', orbiting);
  const key = on.map((p) => p.color).join(',');
  if (orbiting && key !== orbitKey) {
    pill.style.setProperty('--orbit-stops', orbitStops(on.map((p) => p.color)));
    pill.style.setProperty('--o1', on[0].color); // static rim under reduced motion
  }
  orbitKey = orbiting ? key : '';
  applyIdle(list.length > 0);
  inUseText = on.length ? `In use: ${on.map((p) => p.name).join(', ')}` : '';
  applyLabel();
}

// ---------- idle circle (Settings > Appearance) ----------
// Agents pause between steps, so the pill waits a little before it shrinks. "No accounts linked"
// always stays readable.
const IDLE_MS = 30000;
function applyIdle(any = true) {
  if (activeIds.length) {
    clearTimeout(idleTimer);
    idleTimer = null;
    resting = false;
  } else if (!resting && !idleTimer) {
    idleTimer = setTimeout(() => {
      idleTimer = null;
      resting = true;
      applyIdle();
    }, IDLE_MS);
  }
  pill.classList.toggle('circle', idleCircle && resting && any);
}

// ---------- hover / pin ----------
function applyExpanded() {
  pill.classList.toggle('expanded', hover || pinned);
  pill.classList.toggle('collapsed', !(hover || pinned));
  if (pinned && glowAck.open) acknowledge();
}

function onEnter() {
  clearTimeout(leaveTimer);
  hover = true;
  window.island.setInteractive(true);
  applyExpanded();
  if (glowAck.hover) acknowledge();
}
function onLeave() {
  hover = false;
  applyExpanded();
  clearTimeout(leaveTimer);
  // keep window interactive until collapse animation ends, then click-through
  leaveTimer = setTimeout(() => window.island.setInteractive(false), 600);
}
// #edge (auto-hide only) covers the gap above the pill: a mouse at the very top of the screen opens
// the pill and keeps it open while it slides down.
for (const target of [pill, edge]) {
  target.addEventListener('mouseenter', onEnter);
  target.addEventListener('mouseleave', onLeave);
}
pill.addEventListener('click', () => {
  pinned = !pinned;
  applyExpanded();
});

window.island.onUsage((s) => {
  state = s;
  activeIds = s.active || [];
  render();
});
window.island.onActive((a) => {
  activeIds = a || [];
  applyOrbit();
});
// Ctrl+Alt+I pins with the keyboard: the pill takes focus (screen readers read the summary) and
// Escape, the shortcut again, or clicking elsewhere hands focus back.
let keyboardPinned = false;
function releaseKeyboard() {
  if (!keyboardPinned) return;
  keyboardPinned = false;
  pill.removeAttribute('tabindex');
  window.island.setKeyboard(false);
  if (!hover) window.island.setInteractive(false);
}
window.island.onTogglePin((how) => {
  pinned = !pinned;
  applyExpanded();
  if (pinned && how.keyboard) {
    keyboardPinned = true;
    window.island.setInteractive(true);
    window.island.setKeyboard(true);
    pill.tabIndex = 0;
    setTimeout(() => pill.focus(), 60);
  } else if (!pinned) releaseKeyboard();
});
pill.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !pinned) return;
  pinned = false;
  applyExpanded();
  releaseKeyboard();
});
window.addEventListener('blur', releaseKeyboard); // stays pinned open, gives focus back

setInterval(render, 30000); // keep reset countdowns fresh
