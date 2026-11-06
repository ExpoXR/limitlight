const pill = document.getElementById('island');
const miniBox = document.getElementById('mini');
const fullBox = document.getElementById('full');
const emptyBox = document.getElementById('empty');

let state = null;
let activeIds = [];
let orbitOn = true;
let pinned = false;
let hover = false;
let leaveTimer = null;

// ---------- appearance ----------
function applyAppearance(a) {
  if (!a) return;
  const n = parseInt(a.color.slice(1), 16);
  const r = document.documentElement.style;
  r.setProperty('--glass-rgb', `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`);
  r.setProperty('--glass-a', String(a.alpha));
  orbitOn = a.orbit !== false;
  applyOrbit();
}
window.island.getAppearance().then(applyAppearance);
window.island.onAppearance(applyAppearance);

// ---------- helpers ----------
const lvl = (p) => (p >= 95 ? 'lvl-crit' : p >= 80 ? 'lvl-warn' : '');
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

// Header marker: always text, never colour alone.
function statusText(p) {
  const e = p.error || {};
  if (p.status === 'loading') return 'Loading...';
  if (p.status === 'error') return e.message || 'Error';
  if (p.status !== 'stale') return '';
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
  for (const p of list) {
    const m = el('div', 'm');
    m.dataset.id = p.id;
    m.append(el('i', 'dot'), el('b', null, '--'));
    miniBox.append(m);

    const sec = el('section', 'prov');
    sec.dataset.id = p.id;
    const head = el('header');
    head.append(el('i', 'dot'), el('span', 'name', p.name), el('span', 'plan'), el('span', 'err'));
    sec.append(head);
    if (p.llm) {
      const big = el('div', 'bigtok');
      big.append(el('b', 'today', '0'), el('span', null, ' tokens today'));
      const sub = el('div', 'tok');
      sub.append(document.createTextNode('Total '), el('b', 'total', '0'), document.createTextNode('  /  in '), el('b', 'tin', '0'), document.createTextNode(' / out '), el('b', 'tout', '0'));
      sec.append(big, sub);
      fullBox.append(sec);
      continue;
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
      t.append(el('b', 'today', '--'), document.createTextNode(' tok'));
      sec.append(t);
    }
    fullBox.append(sec);
  }
}

function layout(n) {
  const r = pill.style;
  if (!n) {
    r.setProperty('--cw', '170px');
    r.setProperty('--ew', '250px');
    r.setProperty('--eh', '76px');
    return;
  }
  const cols = Math.min(n, 3);
  const rows = Math.ceil(n / 3);
  r.setProperty('--cols', String(cols));
  r.setProperty('--cw', Math.max(130, 44 + n * 74) + 'px');
  r.setProperty('--ew', 36 + cols * 205 + (cols - 1) * 18 + 'px');
  r.setProperty('--eh', 32 + rows * 148 + (rows - 1) * 16 + 'px');
}

function updateProvider(p) {
  const sec = fullBox.querySelector(`[data-id="${p.id}"]`);
  const mini = miniBox.querySelector(`[data-id="${p.id}"]`);
  if (!sec || !mini) return;
  const ok = hasData(p);
  sec.style.setProperty('--c', p.color);
  mini.style.setProperty('--c', p.color);
  sec.classList.toggle('off', !ok);
  sec.classList.toggle('stale', p.status === 'stale');
  mini.classList.toggle('off', !ok);
  mini.classList.toggle('stale', p.status === 'stale');
  const st = statusText(p);
  sec.querySelector('.err').textContent = st;
  sec.querySelector('.err').title = st;
  mini.title = `${p.name}${st ? ` - ${st}` : ''}`;
  sec.querySelector('.plan').textContent = ok && p.plan ? p.plan : '';
  if (p.llm) {
    const c = p.counters || {};
    const tilde = c.est ? '~' : '';
    sec.querySelector('.today').textContent = tilde + fmtTok(c.today || 0);
    sec.querySelector('.total').textContent = tilde + fmtTok(c.total || 0);
    sec.querySelector('.tin').textContent = fmtTok(c.totalIn || 0);
    sec.querySelector('.tout').textContent = fmtTok(c.totalOut || 0);
    mini.querySelector('b').textContent = fmtTok(c.today || 0) + ' tok';
    setLvl(mini, '');
    return;
  }
  const today = sec.querySelector('.today');
  if (today) today.textContent = fmtTok(p.tokens ? p.tokens.today : null);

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

  // worst percentage across all shown windows drives the warn glow
  const worst = Math.max(0, ...list.filter(hasData).flatMap((p) => (p.windows || []).map((w) => (typeof w.pct === 'number' ? w.pct : 0))));
  pill.classList.toggle('glow-warn', worst >= 80 && worst < 95);
  pill.classList.toggle('glow-crit', worst >= 95);
  applyOrbit();
}

// ---------- orbit animation ----------
function applyOrbit() {
  const list = (state && state.providers) || [];
  const on = list.filter((p) => activeIds.includes(p.id));
  const orbiting = orbitOn && on.length > 0;
  pill.classList.toggle('orbiting', orbiting);
  if (orbiting) {
    pill.style.setProperty('--o1', on[0].color);
    pill.style.setProperty('--o2', (on[1] || on[0]).color);
  }
}

// ---------- hover / pin ----------
function applyExpanded() {
  pill.classList.toggle('expanded', hover || pinned);
  pill.classList.toggle('collapsed', !(hover || pinned));
}

pill.addEventListener('mouseenter', () => {
  clearTimeout(leaveTimer);
  hover = true;
  window.island.setInteractive(true);
  applyExpanded();
});
pill.addEventListener('mouseleave', () => {
  hover = false;
  applyExpanded();
  clearTimeout(leaveTimer);
  // keep window interactive until collapse animation ends, then click-through
  leaveTimer = setTimeout(() => window.island.setInteractive(false), 600);
});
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
window.island.onTogglePin(() => {
  pinned = !pinned;
  applyExpanded();
});

setInterval(render, 30000); // keep reset countdowns fresh
