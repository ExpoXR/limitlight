const $ = (id) => document.getElementById(id);
let S = null;

// ---------- tabs ----------
document.querySelectorAll('.tab').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === b.dataset.tab));
    if (b.dataset.tab === 'accounts') loadAccounts();
    if (b.dataset.tab === 'llms') loadLlms();
    if (b.dataset.tab === 'display') drawMap();
  };
});

// ---------- display ----------
function drawMap() {
  const map = $('map');
  const { displays, selected } = S;
  map.innerHTML = '';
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
  for (const d of displays) {
    const el = document.createElement('div');
    el.className = 'mon' + (d.id === selected ? ' sel' : '');
    el.style.left = offX + (d.bounds.x - minX) * scale + 'px';
    el.style.top = offY + (d.bounds.y - minY) * scale + 'px';
    el.style.width = d.bounds.width * scale - 4 + 'px';
    el.style.height = d.bounds.height * scale - 4 + 'px';
    el.innerHTML = `<i class="bar"></i><span class="n">${d.index}</span><span class="l">${d.bounds.width}x${d.bounds.height}${d.primary ? '<br>Primary' : ''}</span>`;
    el.onclick = async () => {
      await window.island.setDisplay(d.id);
      S.selected = d.id;
      drawMap();
    };
    map.appendChild(el);
  }
  const cur = displays.find((d) => d.id === selected);
  $('hint').textContent = cur ? `LimitLight is on Display ${cur.index}. Click another screen to move it.` : 'Click a screen.';
}
$('auto').onchange = () => window.island.setAutostart($('auto').checked);

// ---------- appearance ----------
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
}
$('gcolor').oninput = () => {
  S.glass.color = $('gcolor').value;
  paintGlass(S.glass);
  window.island.update({ glass: { color: S.glass.color } });
};
$('galpha').oninput = () => {
  S.glass.alpha = Number($('galpha').value) / 100;
  paintGlass(S.glass);
  window.island.update({ glass: { alpha: S.glass.alpha } });
};
$('orbit').onchange = () => window.island.update({ orbit: $('orbit').checked });
$('greset').onclick = async () => {
  S.glass = await window.island.resetGlass();
  paintGlass(S.glass);
};

// ---------- accounts ----------
function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

async function loadAccounts() {
  const list = await window.island.getAccounts();
  const box = $('acc');
  // don't wipe a key the user is typing
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'color') return;
  box.textContent = '';
  for (const a of list) {
    const row = mk('div', 'acc ' + a.state);
    const top = mk('div', 'top');

    const color = mk('input');
    color.type = 'color';
    color.value = a.color;
    color.title = 'Color on the pill';
    color.oninput = () => window.island.updateProvider(a.id, { color: color.value });

    const txt = mk('div', 'txt');
    const name = mk('div', 'name', a.name);
    if (a.beta) name.append(mk('small', null, 'BETA'));
    txt.append(name, mk('div', 'det', a.detail + (a.kind === 'cli' && !a.cliFound ? ' (CLI not found)' : '')));

    const show = mk('label', 'show');
    const cb = mk('input');
    cb.type = 'checkbox';
    cb.checked = a.enabled;
    cb.onchange = () => window.island.updateProvider(a.id, { enabled: cb.checked });
    show.append(cb, document.createTextNode('Show'));

    top.append(color, mk('i', 'dot'), txt);
    if (a.state !== 'unlinked') top.append(show);

    if (a.kind === 'cli') {
      const label = !a.cliFound ? 'Install' : a.state === 'linked' ? 'Re-link' : a.state === 'attention' ? 'Sign in again' : 'Link';
      const b = mk('button', 'btn', label);
      b.onclick = async () => {
        await window.island.connect(a.id);
        b.textContent = 'Opened - then Re-check';
      };
      top.append(b);
    } else if (a.kind === 'local') {
      const b = mk('button', 'btn sec', 'Detect');
      b.onclick = async () => {
        b.textContent = 'Checking...';
        await window.island.recheck();
        loadAccounts();
      };
      top.append(b);
    } else if (a.hasSecret) {
      const b = mk('button', 'btn sec', 'Unlink');
      b.onclick = async () => {
        await window.island.clearSecret(a.id);
        loadAccounts();
      };
      top.append(b);
    }
    row.append(top);

    if ((a.kind === 'token' || a.kind === 'apikey') && !a.hasSecret) {
      const sec = mk('div', 'secret');
      const inp = mk('input');
      inp.type = 'password';
      inp.placeholder = a.placeholder || 'Paste key';
      inp.autocomplete = 'off';
      const save = mk('button', 'btn', 'Link');
      const err = mk('div', 'errtxt');
      save.onclick = async () => {
        save.textContent = '...';
        const r = await window.island.setSecret(a.id, inp.value);
        if (r.ok) return loadAccounts();
        err.textContent = r.error || 'Failed';
        save.textContent = 'Link';
      };
      inp.onkeydown = (e) => e.key === 'Enter' && save.click();
      sec.append(inp, save);
      row.append(sec, err);
    }
    if (a.help && a.state !== 'linked') row.append(mk('div', 'helptxt', a.help));
    box.append(row);
  }
}
$('recheck').onclick = async () => {
  $('recheck').textContent = 'Checking...';
  await window.island.recheck();
  await loadAccounts();
  $('recheck').textContent = 'Re-check status';
};
window.addEventListener('focus', () => $('accounts').classList.contains('active') && loadAccounts());

// ---------- llms ----------
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
const PRESET_LLMS = [
  ['Ollama', 'http://localhost:11434'],
  ['LM Studio', 'http://localhost:1234'],
  ['llama.cpp', 'http://localhost:8080'],
  ['OpenAI', 'https://api.openai.com'],
];
for (const [n, u] of PRESET_LLMS) {
  const c = mk('button', 'chip', n);
  c.onclick = () => {
    $('lurl').value = u;
    if (!$('lname').value) $('lname').value = n;
  };
  $('lpresets').append(c);
}

async function loadLlms() {
  const list = await window.island.getLlms();
  const box = $('llmlist');
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'text') return;
  box.textContent = '';
  if (!list.length) box.append(mk('p', 'hint', 'No LLMs yet. Add one below.'));
  for (const l of list) {
    const row = mk('div', 'acc llm ' + (l.error ? 'attention' : 'linked'));
    const top = mk('div', 'top');
    const color = mk('input');
    color.type = 'color';
    color.value = l.color;
    color.oninput = () => window.island.updateLlm(l.id, { color: color.value });
    const name = mk('input', 'name-in');
    name.type = 'text';
    name.value = l.name;
    name.maxLength = 40;
    name.onchange = () => window.island.updateLlm(l.id, { name: name.value });
    const show = mk('label', 'show');
    const cb = mk('input');
    cb.type = 'checkbox';
    cb.checked = l.enabled;
    cb.onchange = () => window.island.updateLlm(l.id, { enabled: cb.checked });
    show.append(cb, document.createTextNode('Show'));
    top.append(color, mk('i', 'dot'), name, show);
    row.append(top);

    const meta = mk('div', 'meta');
    const addr = mk('code', null, 'http://127.0.0.1:' + l.port);
    const copy = mk('button', 'btn sec', 'Copy');
    copy.onclick = () =>
      navigator.clipboard.writeText(addr.textContent).then(() => {
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy'), 1200);
      });
    meta.append(document.createTextNode('Point your app to '), addr, copy);
    row.append(meta);

    const stats = mk('div', 'meta');
    const t = l.stats.est ? '~' : '';
    const bits = [['Today ', t + fmtN(l.stats.today)], ['Total ', t + fmtN(l.stats.total)], ['In ', fmtN(l.stats.totalIn)], ['Out ', fmtN(l.stats.totalOut)]];
    for (const [k, v] of bits) {
      const sp = mk('span', null, k);
      sp.append(mk('b', null, v));
      stats.append(sp);
    }
    row.append(stats);
    if (l.error) row.append(mk('div', 'errtxt', l.error));

    const r2 = mk('div', 'row2');
    const url = mk('input');
    url.type = 'text';
    url.value = l.baseUrl;
    url.title = 'Real server address';
    url.onchange = () => window.island.updateLlm(l.id, { baseUrl: url.value });
    const reset = mk('button', 'btn sec', 'Reset counter');
    reset.onclick = async () => {
      await window.island.resetLlm(l.id);
      loadLlms();
    };
    const del = mk('button', 'btn sec', 'Remove');
    del.onclick = async () => {
      await window.island.removeLlm(l.id);
      loadLlms();
    };
    r2.append(url, reset, del);
    row.append(r2);
    box.append(row);
  }
}
$('ladd').onclick = async () => {
  $('lerr').textContent = '';
  const r = await window.island.addLlm({ name: $('lname').value, baseUrl: $('lurl').value });
  if (!r.ok) {
    $('lerr').textContent = r.error;
    return;
  }
  $('lname').value = '';
  $('lurl').value = '';
  loadLlms();
};
setInterval(() => $('llms').classList.contains('active') && loadLlms(), 5000);
// About tab: logo and text link both open the ExpoXR site (main process only allows this exact URL)
document.querySelectorAll('.ext').forEach((a) => {
  a.onclick = (e) => {
    e.preventDefault();
    window.island.openExternal('https://expoxr.com');
  };
});

// ---------- refresh ----------
const PRESETS = [
  [1, '1s'], [5, '5s'], [15, '15s'], [30, '30s'], [60, '1 min'], [300, '5 min'], [600, '10 min'], [1800, '30 min'],
];
function paintRefresh() {
  const sec = S.refreshSec;
  const unit = sec % 3600 === 0 ? 3600 : sec % 60 === 0 ? 60 : 1;
  $('runit').value = String(unit);
  $('rval').value = sec / unit;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.s) === sec));
  $('rnote').textContent = `Updating every ${sec}s` + (sec < 60 ? ' (Claude: every 60s)' : '') + '.';
}
function setRefresh(sec) {
  sec = Math.max(1, Math.min(86400, Math.round(sec) || 30));
  S.refreshSec = sec;
  paintRefresh();
  window.island.update({ refreshSec: sec });
}
for (const [s, l] of PRESETS) {
  const c = document.createElement('button');
  c.className = 'chip';
  c.dataset.s = s;
  c.textContent = l;
  c.onclick = () => setRefresh(s);
  $('chips').appendChild(c);
}
const fromInputs = () => setRefresh(Number($('rval').value) * Number($('runit').value));
$('rval').onchange = fromInputs;
$('runit').onchange = fromInputs;

$('done').onclick = () => window.island.closeSettings();

// ---------- init ----------
(async () => {
  S = await window.island.getSettings();
  $('auto').checked = S.autostart;
  $('ver').textContent = S.version;
  $('orbit').checked = S.orbit !== false;
  paintGlass(S.glass);
  paintRefresh();
  drawMap();
})();
