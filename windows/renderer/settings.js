const $ = (id) => document.getElementById(id);
const api = window.limitlight;
let S = null;

// ---------- helpers ----------
function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(label, cls = 'ex-button ex-button--secondary ex-button--sm') {
  const b = mk('button', cls, label);
  b.type = 'button';
  return b;
}
const mins = (ms) => Math.max(1, Math.round(ms / 60000));
function fmtAgo(t) {
  if (!t) return 'never';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 2880 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}
function fmtIn(t) {
  if (!t) return '-';
  const s = Math.round((t - Date.now()) / 1000);
  if (s <= 0) return 'now';
  return s < 90 ? `in ${s}s` : s < 5400 ? `in ${Math.round(s / 60)}m` : `in ${Math.round(s / 3600)}h`;
}
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n || 0));
const fmtSec = (s) => (s % 3600 === 0 ? `${s / 3600} h` : s % 60 === 0 ? `${s / 60} min` : `${s} s`);
// Keyboard focus inside a list means the user is editing: don't rebuild it under them.
const editing = (box) => box.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);

let toastTimer = null;
function toast(msg, { action, onAction, warn = false, ms = 2500 } = {}) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('warn', warn);
  if (action) {
    const b = button(action);
    b.onclick = () => {
      t.classList.remove('show');
      onAction();
    };
    t.append(b);
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const saved = () => toast('Saved');

// Destructive actions ask first. <dialog>: Escape cancels the dialog, never closes the window.
function confirmAction(title, body, ok) {
  const d = $('confirm');
  $('confirm-t').textContent = title;
  $('confirm-b').textContent = body;
  $('confirm-ok').textContent = ok;
  d.returnValue = '';
  d.showModal();
  return new Promise((resolve) => d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }));
}

// Disable a button while its async action runs.
async function busy(b, label, fn) {
  const text = b.textContent;
  b.disabled = true;
  if (label) b.textContent = label;
  try {
    return await fn();
  } finally {
    b.disabled = false;
    b.textContent = text;
  }
}

async function update(patch, { quiet = false } = {}) {
  const r = await api.update(patch);
  if (r) Object.assign(S, r);
  if (!quiet) saved();
  return r;
}

// ---------- tabs (roving tabindex, arrow keys) ----------
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(tab, focus = false) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
  onShow(tab.getAttribute('aria-controls'));
}
tabs.forEach((t, i) => {
  t.onclick = () => selectTab(t);
  t.onkeydown = (e) => {
    const k = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    selectTab(tabs[(k + tabs.length) % tabs.length], true);
  };
});
function onShow(id) {
  if (id === 'accounts') loadAccounts();
  if (id === 'llms') loadLlms();
  if (id === 'display') drawMap();
  if (id === 'refresh') loadSchedule();
  if (id === 'appearance') loadOrder();
}
const shown = (id) => !$(id).hidden;

// ---------- first-run setup ----------
const STEPS = [
  ['welcome', 'Welcome'],
  ['display', 'Screen'],
  ['accounts', 'Accounts'],
  ['appearance', 'Look'],
  ['finish', 'Finish'],
];
let step = 0;
function setupMode(on) {
  $('steps').hidden = !on;
  $('tabs').hidden = on;
  $('back').hidden = !on;
  $('next').hidden = !on;
  $('done').textContent = on ? 'Finish' : 'Close';
  $('done').hidden = on;
  if (!on) {
    for (const [id] of STEPS) $(id).hidden = true;
    selectTab(tabs[0]);
  }
}
function showStep(i) {
  step = Math.max(0, Math.min(STEPS.length - 1, i));
  for (const [id] of STEPS) $(id).hidden = true;
  const [id] = STEPS[step];
  $(id).hidden = false;
  $('stepcount').textContent = `Setup - step ${step + 1} of ${STEPS.length}`;
  const ol = $('steplist');
  ol.textContent = '';
  STEPS.forEach(([, label], j) => {
    const li = mk('li', j < step ? 'done' : '', label);
    if (j === step) li.setAttribute('aria-current', 'step');
    ol.append(li);
  });
  $('back').disabled = step === 0;
  const last = step === STEPS.length - 1;
  $('next').hidden = last;
  $('done').hidden = !last;
  if (last) fillSummary();
  onShow(id);
  $(id).querySelector('h1').focus({ preventScroll: true });
  update({ onboardingStep: step }, { quiet: true }); // closing the window continues here next time
}
async function fillSummary() {
  const dl = $('summary');
  dl.textContent = '';
  const cur = S.displays.find((d) => d.id === S.selected);
  const acc = (await api.getAccounts()).filter((a) => a.state !== 'unlinked').map((a) => a.name);
  for (const [k, v] of [
    ['Screen', cur ? `Display ${cur.index}${cur.primary ? ' (primary)' : ''}` : 'Primary display'],
    ['Linked accounts', acc.length ? acc.join(', ') : 'None yet - link them any time in Settings > Accounts'],
    ['Theme', S.theme === 'light' ? 'Light' : 'Dark'],
    ['Start with Windows', S.autostart ? 'Yes' : 'No'],
  ]) dl.append(mk('dt', null, k), mk('dd', null, v));
}
$('back').onclick = () => showStep(step - 1);
$('next').onclick = () => showStep(step + 1);
$('done').onclick = async () => {
  if (!S.firstRunDone) {
    await api.finishOnboarding();
    S.firstRunDone = true;
    setupMode(false);
    toast('Setup complete');
    return;
  }
  api.closeSettings();
};
for (const [id] of STEPS) $(id).querySelector('h1').tabIndex = -1;

// ---------- display ----------
async function pickDisplay(id) {
  await api.setDisplay(id);
  S.selected = id;
  drawMap();
  $('map').querySelector('[aria-checked=true]').focus();
  saved();
}
function drawMap() {
  const map = $('map');
  const { displays, selected } = S;
  map.textContent = '';
  const minX = Math.min(...displays.map((d) => d.bounds.x));
  const minY = Math.min(...displays.map((d) => d.bounds.y));
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width));
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height));
  const pad = 14;
  const bw = map.clientWidth - pad * 2;
  const bh = map.clientHeight - pad * 2;
  const scale = Math.min(bw / (maxX - minX), bh / (maxY - minY));
  const offX = pad + (bw - (maxX - minX) * scale) / 2;
  const offY = pad + (bh - (maxY - minY) * scale) / 2;
  displays.forEach((d, i) => {
    const el = button('', 'mon');
    el.setAttribute('role', 'radio');
    el.setAttribute('aria-checked', String(d.id === selected));
    el.setAttribute('aria-label', `Display ${d.index}, ${d.bounds.width} by ${d.bounds.height}${d.primary ? ', primary' : ''}`);
    el.tabIndex = d.id === selected ? 0 : -1;
    el.style.left = offX + (d.bounds.x - minX) * scale + 'px';
    el.style.top = offY + (d.bounds.y - minY) * scale + 'px';
    el.style.width = d.bounds.width * scale - 4 + 'px';
    el.style.height = d.bounds.height * scale - 4 + 'px';
    el.append(mk('i', 'bar'), mk('span', 'n', String(d.index)), mk('span', 'l', `${d.bounds.width}x${d.bounds.height}${d.primary ? ' - Primary' : ''}`));
    el.onclick = () => pickDisplay(d.id);
    el.onkeydown = (e) => {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      pickDisplay(displays[(i + k + displays.length) % displays.length].id);
    };
    map.append(el);
  });
  const cur = displays.find((d) => d.id === selected);
  $('hint').textContent = cur ? `LimitLight is on Display ${cur.index}. Choose another screen to move it.` : 'Choose a screen.';
}
$('auto').onchange = async () => {
  await api.setAutostart($('auto').checked);
  S.autostart = $('auto').checked;
  saved();
};
window.addEventListener('resize', () => shown('display') && drawMap());

// ---------- appearance ----------
for (const r of document.querySelectorAll('input[name=theme]')) {
  r.onchange = () => {
    document.documentElement.dataset.theme = r.value;
    document.documentElement.dataset.themePreference = r.value;
    update({ theme: r.value });
  };
}
function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function paintGlass(g) {
  const [r, gg, b] = hexToRgb(g.color);
  $('gcolor').value = g.color;
  $('gcolorv').textContent = g.color.toUpperCase();
  $('galpha').value = Math.round(g.alpha * 100);
  $('galphav').textContent = Math.round(g.alpha * 100) + '%';
  const rgba = `rgba(${r}, ${gg}, ${b}, ${g.alpha.toFixed(2)})`;
  $('rgba').textContent = rgba;
  $('pv').style.setProperty('--pv', rgba);
  const rim = g.rim || '#ffffff';
  $('grim').value = rim;
  $('grimv').textContent = rim.toUpperCase();
  $('pv').style.setProperty('--pv-rim', hexToRgb(rim).join(' ')); // space-separated: used as rgb(var(--pv-rim) / 28%)
}
function paintRadius(r) {
  $('gradius').value = r;
  $('gradiusv').textContent = r + ' px';
  $('pv').style.borderRadius = r + 'px';
}
// The pill previews live; settings are saved once the slider rests (one "Saved", not one per pixel).
let glassTimer = null;
const saveSoon = (patch) => {
  api.update(patch); // live on the pill
  clearTimeout(glassTimer);
  glassTimer = setTimeout(saved, 400);
};
$('gcolor').oninput = () => {
  S.glass.color = $('gcolor').value;
  paintGlass(S.glass);
  saveSoon({ glass: { color: S.glass.color } });
};
$('grim').oninput = () => {
  S.glass.rim = $('grim').value;
  paintGlass(S.glass);
  saveSoon({ glass: { rim: S.glass.rim } });
};
$('galpha').oninput = () => {
  S.glass.alpha = Number($('galpha').value) / 100;
  paintGlass(S.glass);
  saveSoon({ glass: { alpha: S.glass.alpha } });
};
$('gradius').oninput = () => {
  S.radius = Number($('gradius').value);
  paintRadius(S.radius);
  saveSoon({ radius: S.radius });
};
$('greset').onclick = async () => {
  S.glass = await api.resetGlass();
  S.radius = S.defaults.radius;
  paintGlass(S.glass);
  paintRadius(S.radius);
  saved();
};
$('orbit').onchange = () => update({ orbit: $('orbit').checked });

function checkThresholds() {
  const w = Number($('warn').value);
  const c = Number($('crit').value);
  const bad = !Number.isInteger(w) || !Number.isInteger(c) || w < 1 || c > 100 || w >= c;
  $('thr-e').textContent = bad ? 'Use whole numbers from 1 to 100, with "nearing limit" below "critical".' : '';
  $('warn').setAttribute('aria-invalid', String(bad));
  $('crit').setAttribute('aria-invalid', String(bad));
  if (!bad) update({ warnPct: w, critPct: c });
}
// Warning glow acknowledgement
function paintAck() {
  const a = S.glowAck;
  $('ackhover').checked = a.hover;
  $('ackopen').checked = a.open;
  $('acktimer').checked = a.afterSec > 0;
  const unit = a.afterSec && a.afterSec % 60 === 0 ? 60 : 1;
  $('ackunit').value = String(unit);
  $('ackval').value = a.afterSec ? a.afterSec / unit : 30;
  $('ackval').disabled = $('ackunit').disabled = !(a.afterSec > 0);
}
function saveAck() {
  const n = Math.round(Number($('ackval').value));
  const okN = n >= 1 && n <= 1440;
  $('ackval').setAttribute('aria-invalid', String($('acktimer').checked && !okN));
  if ($('acktimer').checked && !okN) return toast('Choose 1 to 1440.', { warn: true });
  S.glowAck = { hover: $('ackhover').checked, open: $('ackopen').checked, afterSec: $('acktimer').checked ? n * Number($('ackunit').value) : 0 };
  paintAck();
  update({ glowAck: S.glowAck });
}
for (const id of ['ackhover', 'ackopen', 'acktimer', 'ackval', 'ackunit']) $(id).onchange = saveAck;
$('warn').onchange = checkThresholds;
$('crit').onchange = checkThresholds;
$('maxvis').onchange = () => {
  const n = Math.round(Number($('maxvis').value));
  const ok = n >= 1 && n <= 12;
  $('maxvis').setAttribute('aria-invalid', String(!ok));
  if (ok) update({ maxVisible: n });
  else toast('Choose 1 to 12 items.', { warn: true });
};

// Pill order: linked providers and LLMs, moved with up/down buttons (keyboard friendly).
async function loadOrder() {
  const box = $('order');
  const [acc, llms] = await Promise.all([api.getAccounts(), api.getLlms()]);
  const items = [...acc.filter((a) => a.state !== 'unlinked').map((a) => ({ id: a.id, name: a.name, color: a.color })), ...llms.map((l) => ({ id: l.id, name: l.name, color: l.color }))];
  const rank = (id) => (S.order.includes(id) ? S.order.indexOf(id) : 1000 + items.findIndex((x) => x.id === id));
  items.sort((a, b) => rank(a.id) - rank(b.id));
  box.textContent = '';
  if (!items.length) return box.append(mk('li', null, 'Link an account first.'));
  items.forEach((it, i) => {
    const li = mk('li');
    const dot = mk('i', 'dot');
    dot.style.background = it.color;
    const up = button('↑', 'icon-btn');
    const down = button('↓', 'icon-btn');
    up.setAttribute('aria-label', `Move ${it.name} up`);
    down.setAttribute('aria-label', `Move ${it.name} down`);
    up.disabled = i === 0;
    down.disabled = i === items.length - 1;
    const move = async (d) => {
      const ids = items.map((x) => x.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      S.order = ids;
      await update({ order: ids });
      await loadOrder();
      const btns = box.querySelectorAll('li')[i + d].querySelectorAll('.icon-btn');
      (d < 0 ? btns[0] : btns[1]).focus();
    };
    up.onclick = () => move(-1);
    down.onclick = () => move(1);
    li.append(dot, mk('span', 'nm', it.name), up, down);
    box.append(li);
  });
}

// ---------- accounts ----------
// Status badge: text plus colour, never colour alone.
function badge(a) {
  const B = (text, kind) => mk('span', `ex-badge${kind ? ' ex-badge--' + kind : ''}`, text);
  if (a.state === 'unlinked') return B('Not linked');
  if (!a.enabled) return B('Disabled');
  if (a.state === 'attention') return B('Needs sign-in', 'danger');
  if (a.status === 'current') return B('Linked', 'success');
  if (a.status === 'loading') return B('Checking...', 'info');
  if (a.errorCode === 'no_data') return B('Linked - no usage yet', 'info');
  if (a.errorCode === 'rate_limited') return B(a.retryAt ? `Rate limited - retry in ${mins(a.retryAt - Date.now())}m` : 'Rate limited', 'warning');
  if (a.errorCode === 'offline') return B('Offline', 'warning');
  if (a.beta) return B('Beta provider unavailable', 'warning');
  return B('Temporarily unavailable', 'warning');
}

async function loadAccounts() {
  const box = $('acc');
  if (editing(box)) return;
  const list = await api.getAccounts();
  box.textContent = '';
  for (const a of list) {
    const card = mk('div', 'ex-card');
    const top = mk('div', 'card-top');

    const color = mk('input');
    color.type = 'color';
    color.value = a.color;
    color.setAttribute('aria-label', `${a.name} color on the pill`);
    color.onchange = async () => {
      await api.updateProvider(a.id, { color: color.value });
      saved();
    };

    const txt = mk('div', 'txt');
    const name = mk('div', 'name', a.name + ' ');
    if (a.beta) name.append(mk('span', 'ex-badge beta', 'Beta'));
    const det = [a.detail];
    if (a.kind === 'cli' && !a.cliFound) det.push('CLI not found');
    if (a.state !== 'unlinked') det.push(`last success ${fmtAgo(a.dataAt)}`);
    txt.append(name, mk('div', 'det', det.join(' - ')));
    top.append(color, txt, badge(a));

    if (a.state !== 'unlinked') {
      const show = mk('label', 'show');
      const cb = mk('input');
      cb.type = 'checkbox';
      cb.checked = a.enabled;
      cb.onchange = async () => {
        await api.updateProvider(a.id, { enabled: cb.checked });
        saved();
        loadAccounts();
      };
      show.append(cb, document.createTextNode('Show on pill'));
      top.append(show);
    }

    if (a.kind === 'cli') {
      const label = !a.cliFound ? 'Install' : a.state === 'linked' ? 'Re-link' : a.state === 'attention' ? 'Sign in again' : 'Link';
      const b = button(label, a.state === 'linked' ? 'ex-button ex-button--secondary ex-button--sm' : 'ex-button ex-button--sm');
      b.onclick = async () => {
        await api.connect(a.id);
        toast(a.cliFound ? 'A terminal opened for the sign-in. Press "Re-check status" when you are done.' : 'Opened the install page.', { ms: 5000 });
      };
      top.append(b);
    } else if (a.kind === 'local') {
      const b = button('Detect');
      b.onclick = () => busy(b, 'Checking...', async () => {
        await api.recheck();
        await loadAccounts();
      });
      top.append(b);
    } else if (a.hasSecret) {
      const b = button('Unlink');
      b.onclick = async () => {
        const ok = await confirmAction(`Unlink ${a.name}?`, `The saved key is deleted from this PC and ${a.name} disappears from the pill. Your ${a.name} account itself is not changed; you can paste the key again any time.`, 'Unlink');
        if (!ok) return;
        await busy(b, 'Unlinking...', () => api.clearSecret(a.id));
        toast(`${a.name} unlinked`);
        loadAccounts();
      };
      top.append(b);
    }
    card.append(top);
    if (a.tokens && a.state !== 'unlinked') {
      // W4 breakdown: processed includes prompt-cache reads, new leaves them out
      const t = a.tokens;
      const meta = mk('div', 'meta');
      for (const [k, v] of [
        ['Today ', `${fmtN(t.today)} processed, ${fmtN(t.todayNew)} new`],
        ['Last 7 days ', `${fmtN(t.week)} processed, ${fmtN(t.weekNew)} new`],
      ]) {
        const sp = mk('span', null, k);
        sp.append(mk('b', null, v));
        meta.append(sp);
      }
      meta.append(mk('span', null, 'tokens from this PC\u2019s logs; cache reads count as processed only'));
      card.append(meta);
    }

    if ((a.kind === 'token' || a.kind === 'apikey') && !a.hasSecret) {
      const row = mk('div', 'card-row');
      const inp = mk('input', 'ex-field');
      inp.type = 'password';
      inp.placeholder = a.placeholder || 'Paste key';
      inp.autocomplete = 'off';
      inp.setAttribute('aria-label', `${a.name} key`);
      const err = mk('p', 'ex-error');
      err.id = `err-${a.id}`;
      inp.setAttribute('aria-describedby', err.id);
      const save = button('Link', 'ex-button ex-button--sm');
      save.onclick = () => busy(save, 'Checking...', async () => {
        const r = await api.setSecret(a.id, inp.value);
        if (r.ok) {
          toast(`${a.name} linked`);
          inp.blur();
          return loadAccounts();
        }
        err.textContent = r.error || 'Failed';
        inp.setAttribute('aria-invalid', 'true');
      });
      inp.onkeydown = (e) => e.key === 'Enter' && save.click();
      row.append(inp, save);
      card.append(row, err);
    }
    if (a.help && a.state !== 'linked') card.append(mk('p', 'ex-helper', a.help));
    box.append(card);
  }
}
$('recheck').onclick = () => busy($('recheck'), 'Checking...', async () => {
  await api.recheck();
  await loadAccounts();
  toast('Status checked');
});
window.addEventListener('focus', () => shown('accounts') && loadAccounts());

// ---------- LLMs ----------
const PRESET_LLMS = [
  ['Ollama', 'http://localhost:11434'],
  ['LM Studio', 'http://localhost:1234'],
  ['llama.cpp', 'http://localhost:8080'],
  ['OpenAI', 'https://api.openai.com'],
];
for (const [n, u] of PRESET_LLMS) {
  const c = button(n, 'chip');
  c.onclick = () => {
    $('lurl').value = u;
    if (!$('lname').value) $('lname').value = n;
  };
  $('lpresets').append(c);
}
const copy = async (text, b) => {
  await navigator.clipboard.writeText(text);
  const t = b.textContent;
  b.textContent = 'Copied';
  setTimeout(() => (b.textContent = t), 1200);
};

function llmCard(l) {
  const card = mk('div', 'ex-card');
  const top = mk('div', 'card-top');
  const color = mk('input');
  color.type = 'color';
  color.value = l.color;
  color.setAttribute('aria-label', `${l.name} color on the pill`);
  color.onchange = async () => {
    await api.updateLlm(l.id, { color: color.value });
    saved();
  };
  const name = mk('input', 'name-in');
  name.type = 'text';
  name.value = l.name;
  name.maxLength = 40;
  name.setAttribute('aria-label', 'Name');
  name.onchange = async () => {
    await api.updateLlm(l.id, { name: name.value });
    saved();
  };
  const ok = l.listening && !l.error;
  const st = mk('span', `ex-badge ex-badge--${ok ? 'success' : 'danger'}`, ok ? 'Listening' : 'Not running');
  const show = mk('label', 'show');
  const cb = mk('input');
  cb.type = 'checkbox';
  cb.checked = l.enabled;
  cb.onchange = async () => {
    await api.updateLlm(l.id, { enabled: cb.checked });
    saved();
  };
  show.append(cb, document.createTextNode('Show on pill'));
  top.append(color, name, st, show);
  card.append(top);

  const endpoint = 'http://127.0.0.1:' + l.port;
  const where = mk('div', 'meta');
  where.append(document.createTextNode('Point your app to '), mk('code', null, endpoint), document.createTextNode(' (OpenAI-style apps: '), mk('code', null, endpoint + '/v1'), document.createTextNode(')'));
  card.append(where);

  const health = mk('div', 'meta');
  const bits = [
    ['Last success ', fmtAgo(l.lastOkAt)],
    ['Active requests ', String(l.active || 0)],
    ['Today ', (l.stats.todayEst ? '~' : '') + fmtN(l.stats.today)],
    ['Total ', (l.stats.totalEst ? '~' : '') + fmtN(l.stats.total)],
    ['In ', fmtN(l.stats.totalIn)],
    ['Out ', fmtN(l.stats.totalOut)],
  ];
  if (l.lastError) bits.splice(1, 0, ['Last problem ', `${l.lastError.category}, ${fmtAgo(l.lastError.at)}`]);
  for (const [k, v] of bits) {
    const sp = mk('span', null, k);
    sp.append(mk('b', null, v));
    health.append(sp);
  }
  card.append(health);
  if (l.error) card.append(mk('p', 'ex-error', l.error));

  const row = mk('div', 'card-row');
  const url = mk('input', 'ex-field');
  url.type = 'text';
  url.value = l.baseUrl;
  url.setAttribute('aria-label', 'Real server address');
  const urlErr = mk('p', 'ex-error');
  urlErr.id = `url-${l.id}`;
  url.setAttribute('aria-describedby', urlErr.id);
  url.onchange = async () => {
    const r = await api.updateLlm(l.id, { baseUrl: url.value });
    url.setAttribute('aria-invalid', String(!r.ok));
    urlErr.textContent = r.ok ? r.warning || '' : r.error;
    if (r.ok) saved();
  };
  const copyB = button('Copy address');
  copyB.onclick = () => copy(endpoint, copyB);
  const test = button('Test connection');
  test.onclick = () => busy(test, 'Testing...', async () => {
    const r = await api.testLlm(l.id);
    toast(`${l.name}: ${r.detail}`, { warn: !r.ok, ms: 5000 });
  });
  row.append(url, copyB, test);
  card.append(row, urlErr);

  // access token
  const tok = mk('div', 'token');
  const tl = mk('label', 'check');
  const tcb = mk('input');
  tcb.type = 'checkbox';
  tcb.checked = !!l.requireToken;
  tcb.onchange = async () => {
    const r = await api.setLlmToken(l.id, tcb.checked);
    if (!r.ok) {
      tcb.checked = !tcb.checked;
      return toast(r.error, { warn: true });
    }
    saved();
    loadLlms();
  };
  tl.append(tcb, document.createTextNode('Require an access token (needed for apps that run in a web browser)'));
  tok.append(tl);
  if (l.requireToken && l.token) {
    const tr = mk('div', 'card-row');
    const tc = button('Copy token');
    tc.onclick = () => copy(l.token, tc);
    tr.append(mk('code', null, l.token), tc);
    tok.append(tr, mk('p', 'ex-helper', 'Your app must send it as the header "X-LimitLight-Token", or as "Authorization: Bearer <token>" when it needs no API key of its own.'));
  } else {
    tok.append(mk('p', 'ex-helper', 'Without a token, desktop apps and scripts on this PC can use the address, and requests from web pages are refused.'));
  }
  card.append(tok);

  const act = mk('div', 'card-row');
  const reset = button('Reset counter');
  reset.onclick = async () => {
    if (!(await confirmAction(`Reset ${l.name}'s counter?`, 'Today and total token counts for this LLM go back to zero. This cannot be undone.', 'Reset counter'))) return;
    await api.resetLlm(l.id);
    toast('Counter reset');
    loadLlms();
  };
  const del = button('Remove');
  del.onclick = async () => {
    if (!(await confirmAction(`Remove ${l.name}?`, `Its local address ${endpoint} stops working at once, and its token counts are deleted.`, 'Remove'))) return;
    const r = await api.removeLlm(l.id);
    loadLlms();
    toast(`${l.name} removed`, {
      action: 'Undo',
      ms: r.undoMs || 10000,
      onAction: async () => {
        await api.restoreLlm(l.id);
        toast(`${l.name} restored`);
        loadLlms();
      },
    });
  };
  act.append(reset, del);
  card.append(act);
  return card;
}

async function loadLlms() {
  const box = $('llmlist');
  if (editing(box)) return;
  const list = await api.getLlms();
  box.textContent = '';
  if (!list.length) box.append(mk('p', 'ex-helper', 'No LLMs yet. Add one below.'));
  for (const l of list) box.append(llmCard(l));
}
$('ladd').onclick = () => busy($('ladd'), 'Adding...', async () => {
  $('lerr').textContent = '';
  const r = await api.addLlm({ name: $('lname').value, baseUrl: $('lurl').value });
  $('lurl').setAttribute('aria-invalid', String(!r.ok));
  if (!r.ok) {
    $('lerr').textContent = r.error;
    return;
  }
  $('lname').value = '';
  $('lurl').value = '';
  toast(r.warning ? `Added. ${r.warning}` : 'LLM added', { warn: !!r.warning, ms: r.warning ? 7000 : 2500 });
  loadLlms();
});
$('idle').onchange = () => {
  const n = Math.round(Number($('idle').value));
  const ok = n >= 30 && n <= 3600;
  $('idle').setAttribute('aria-invalid', String(!ok));
  if (ok) update({ llmIdleSec: n });
  else toast('Choose 30 to 3600 seconds.', { warn: true });
};
setInterval(() => shown('llms') && loadLlms(), 5000);

// ---------- refresh ----------
const PRESETS = [[1, '1s'], [5, '5s'], [15, '15s'], [30, '30s'], [60, '1 min'], [300, '5 min'], [600, '10 min'], [1800, '30 min']];
for (const [s, l] of PRESETS) {
  const c = button(l, 'chip');
  c.dataset.s = s;
  c.onclick = () => setRefresh(s);
  $('chips').append(c);
}
function paintRefresh() {
  const sec = S.refreshSec;
  const unit = sec % 3600 === 0 ? 3600 : sec % 60 === 0 ? 60 : 1;
  $('runit').value = String(unit);
  $('rval').value = sec / unit;
  for (const c of $('chips').querySelectorAll('.chip')) c.setAttribute('aria-pressed', String(Number(c.dataset.s) === sec));
}
async function setRefresh(sec) {
  S.refreshSec = sec;
  $('rerr').textContent = '';
  $('rval').setAttribute('aria-invalid', 'false');
  paintRefresh();
  await update({ refreshSec: sec });
  loadSchedule();
}
function fromInputs() {
  const v = Number($('rval').value);
  const sec = Math.round(v * Number($('runit').value));
  const ok = Number.isFinite(v) && v > 0 && sec >= 1 && sec <= 86400;
  $('rerr').textContent = ok ? '' : 'Choose from 1 second to 24 hours.';
  $('rval').setAttribute('aria-invalid', String(!ok));
  if (ok) setRefresh(sec);
}
$('rval').onchange = fromInputs;
$('runit').onchange = fromInputs;

async function loadSchedule() {
  const rows = await api.getSchedule();
  const tb = $('sched');
  tb.textContent = '';
  if (!rows.length) {
    const tr = mk('tr');
    const td = mk('td', null, 'No linked accounts yet.');
    td.colSpan = 3;
    tr.append(td);
    tb.append(tr);
  }
  for (const r of rows) {
    const tr = mk('tr');
    let every = fmtSec(r.effectiveSec);
    if (r.calm) every += ' (slowed down after rate limits)';
    else if (r.effectiveSec > S.refreshSec) every += ` (never faster than ${fmtSec(r.minSec)})`;
    const next = r.busy ? 'updating now' : r.retryAt ? `${fmtIn(r.retryAt)} (rate limited)` : fmtIn(r.nextAt);
    tr.append(mk('td', null, r.name + (r.enabled ? '' : ' (hidden)')), mk('td', null, every), mk('td', null, next));
    tb.append(tr);
  }
}
$('refreshnow').onclick = () => busy($('refreshnow'), 'Refreshing...', async () => {
  await api.recheck();
  await loadSchedule();
  toast('Refreshed');
});
setInterval(() => shown('refresh') && loadSchedule(), 1000);

// ---------- about ----------
document.querySelectorAll('.ext').forEach((a) => {
  a.onclick = (e) => {
    e.preventDefault();
    api.openExternal('https://expoxr.com'); // the main process only allows this exact URL
  };
});
$('logs').onclick = () => api.openLogFolder();
$('clearlog').onclick = async () => {
  if (!(await confirmAction('Clear the log?', 'The log file and its older copies are emptied. This cannot be undone; new entries start right away.', 'Clear log'))) return;
  await api.clearLog();
  $('diagmsg').textContent = 'Log cleared.';
};
$('diag').onclick = () => busy($('diag'), 'Copying...', async () => {
  await navigator.clipboard.writeText(await api.getDiagnostics());
  $('diagmsg').textContent = 'Diagnostics copied. Paste them into your support message.';
});

// ---------- init ----------
(async () => {
  S = await api.getSettings();
  $('auto').checked = S.autostart;
  $('ver').textContent = S.version;
  $('orbit').checked = S.orbit !== false;
  $('recovered').hidden = !S.recovered;
  for (const r of document.querySelectorAll('input[name=theme]')) r.checked = r.value === S.theme;
  $('warn').value = S.warnPct;
  $('crit').value = S.critPct;
  $('maxvis').value = S.maxVisible;
  paintAck();
  $('idle').value = S.llmIdleSec;
  paintGlass(S.glass);
  paintRadius(S.radius);
  paintRefresh();
  if (S.firstRunDone) setupMode(false);
  else {
    setupMode(true);
    showStep(S.onboarding.step || 0);
  }
})();
