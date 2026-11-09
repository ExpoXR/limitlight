// Local counting proxy for LLM servers (Ollama, LM Studio, llama.cpp, OpenAI-compatible, Anthropic-format).
// Each configured LLM gets 127.0.0.1:<port>. Requests are forwarded untouched to the real server and
// token counts are read from the responses (streaming or not). Bodies are never stored.
const http = require('http');
const https = require('https');
const net = require('net');
const crypto = require('crypto');
const { pipeline } = require('stream');
const fs = require('fs');
const path = require('path');
const { userData } = require('./paths');
const storage = require('./storage');
const { log } = require('./log');

const servers = new Map(); // id -> { server, port, baseUrl, error }
const lastAct = {}; // id -> ms of last request start/finish
const inflight = {}; // id -> count
let usage = null;
let saveTimer = null;
let changeCb = () => {};

const file = () => path.join(userData(), 'llm-usage.json');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// llm-usage.json v2: { schemaVersion: 2, llms: { id: R & { models?: { name: R } } } } with
// R = { total: C, days: { 'YYYY-MM-DD': C } }
// with C = { in, out, estIn, estOut }: exact counts and estimates are kept apart.
// v1 was { id: { total: {in,out}, days, est } } with one sticky "estimated" flag; a v1 entry that was
// ever estimated cannot be split, so all of it becomes estimate (it was shown with ~ already). Pure.
const counter = (c = {}, est = false) =>
  est ? { in: 0, out: 0, estIn: c.in || 0, estOut: c.out || 0 } : { in: c.in || 0, out: c.out || 0, estIn: c.estIn || 0, estOut: c.estOut || 0 };

function migrateUsage(raw) {
  if (raw && raw.schemaVersion === 2 && raw.llms && typeof raw.llms === 'object') return raw;
  const llms = {};
  for (const [id, u] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!u || typeof u !== 'object' || !u.total) continue; // one bad row never drops the others
    const est = !!u.est;
    const days = {};
    for (const [k, d] of Object.entries(u.days || {})) days[k] = counter(d, est);
    llms[id] = { total: counter(u.total, est), days };
  }
  return { schemaVersion: 2, llms };
}

function load() {
  if (usage) return usage;
  const raw = storage.read(file(), {}).value;
  usage = migrateUsage(raw);
  if (usage !== raw && raw && Object.keys(raw).length) {
    // keep the v1 file as an export before it is rewritten in the new format
    try {
      fs.writeFileSync(file().replace(/\.json$/, '.v1.json'), JSON.stringify(raw));
    } catch {}
    scheduleSave();
  }
  return usage;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      storage.write(file(), load());
    } catch (e) {
      log.error('[llm] save failed', e.code || e.message);
    }
  }, 2000);
}

// A model entry from 2.1.0-beta.2 was a bare counter (totals only): it becomes a record. Pure.
const record = (x) => (x && x.total ? x : { total: counter(x || {}), days: {} });

function bump(r, inTok, outTok, est) {
  const k = dayKey();
  const d = (r.days[k] = r.days[k] || counter());
  const [fi, fo] = est ? ['estIn', 'estOut'] : ['in', 'out'];
  for (const c of [d, r.total]) {
    c[fi] += inTok;
    c[fo] += outTok;
  }
  const keys = Object.keys(r.days).sort();
  while (keys.length > 60) delete r.days[keys.shift()];
}

function add(id, inTok, outTok, est, model) {
  const all = load().llms;
  const u = (all[id] = all[id] || { total: counter(), days: {} });
  bump(u, inTok, outTok, est);
  // one server, many models (Ollama): per model name as the server reports it, so each can be tracked
  if (model) {
    const ms = (u.models = u.models || {});
    const name = String(model).slice(0, 100);
    bump((ms[name] = record(ms[name])), inTok, outTok, est);
  }
  scheduleSave();
  changeCb(id);
}

// ---------- response parsing ----------
// Exact usage: OpenAI (usage / final stream chunk), Anthropic (message_start + message_delta),
// Ollama (prompt_eval_count / eval_count). Without any: estimate ~4 characters per token from the
// request size and the streamed text (marked as an estimate, kept apart from exact counts).
const MAX_WHOLE_JSON = 8e6; // bytes of a non-streamed JSON body kept for a final parse
const MAX_LINE = 2e6; // longer SSE / NDJSON lines are dropped

function makeParser(contentType, reqBytes) {
  const wantWhole = /application\/json/i.test(contentType || '');
  let buf = '';
  let whole = '';
  let maxIn = 0;
  let maxOut = 0;
  let chars = 0;
  let model = null;

  const text = (o) => {
    const c = o.choices && o.choices[0];
    for (const t of [c && c.delta && c.delta.content, c && c.message && c.message.content, typeof o.response === 'string' && o.response, o.message && typeof o.message.content === 'string' && o.message.content, o.delta && o.delta.text]) {
      if (typeof t === 'string' && t) return t.length;
    }
    return 0;
  };
  const feed = (o) => {
    if (!o || typeof o !== 'object') return;
    const mm = o.model || (o.message && o.message.model); // OpenAI, Ollama / Anthropic message_start
    if (typeof mm === 'string' && mm) model = mm;
    for (const u of [o.usage, o.message && o.message.usage, o.response && o.response.usage]) {
      if (!u || typeof u !== 'object') continue;
      maxIn = Math.max(maxIn, Number(u.prompt_tokens ?? u.input_tokens) || 0);
      maxOut = Math.max(maxOut, Number(u.completion_tokens ?? u.output_tokens) || 0);
    }
    if (typeof o.prompt_eval_count === 'number') maxIn = Math.max(maxIn, o.prompt_eval_count); // Ollama
    if (typeof o.eval_count === 'number') maxOut = Math.max(maxOut, o.eval_count);
    chars += text(o);
  };

  const line = (l) => {
    l = l.trim();
    if (l.startsWith('data:')) l = l.slice(5).trim();
    if (!l || l === '[DONE]' || l[0] !== '{') return;
    try {
      feed(JSON.parse(l));
    } catch {}
  };

  return {
    push(chunk) {
      const s = chunk.toString('utf8');
      if (wantWhole && whole.length < MAX_WHOLE_JSON) whole += s;
      buf += s;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
      if (buf.length > MAX_LINE) buf = ''; // runaway line
    },
    result() {
      if (buf) line(buf);
      if (!maxIn && !maxOut && wantWhole && whole) {
        chars = 0;
        try {
          feed(JSON.parse(whole));
        } catch {}
      }
      if (maxIn || maxOut) return { in: maxIn, out: maxOut, est: false, model };
      if (chars > 0) return { in: Math.ceil(reqBytes / 4), out: Math.ceil(chars / 4), est: true, model };
      return null;
    },
  };
}

// ---------- target validation ----------
const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/i;

// -> { ok: true, baseUrl, remote } | { ok: false, error }. ownPorts: every LimitLight proxy port.
function validateTarget(raw, ownPorts = []) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return { ok: false, error: 'Enter a full address, e.g. http://localhost:11434' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only http:// and https:// addresses work.' };
  if (u.username || u.password) return { ok: false, error: 'Remove the user name and password from the address.' };
  if (u.hash || u.search) return { ok: false, error: 'Remove the ?… or #… part from the address.' };
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  if (LOOPBACK.test(u.hostname) && ownPorts.includes(port)) return { ok: false, error: 'That is a LimitLight address. Enter the real server address.' };
  return { ok: true, baseUrl: (u.origin + u.pathname).replace(/\/+$/, ''), remote: !LOOPBACK.test(u.hostname) };
}

// ---------- proxy ----------
const limits = {
  connectMs: 10000, // upstream TCP/TLS connect
  idleMs: 300000, // upstream silence (no headers / no data); long generations need minutes
  maxBodyBytes: 32 * 1024 * 1024, // request body
  maxPerProxy: 16,
  maxTotal: 64,
  headersTimeoutMs: 10000, // slow clients sending headers (slowloris)
  requestTimeoutMs: 120000, // slow clients sending the body
};
let stopping = false;
let totalInflight = 0;
const health = {}; // id -> { lastOkAt, lastError: { at, category } }

const HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
function endToEnd(h) {
  const out = { ...h };
  const listed = String(h.connection || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const k of [...HOP, ...listed]) delete out[k];
  return out;
}

const json = (res, status, error, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...extra });
  res.end(JSON.stringify({ error }));
};

// A web page in any browser can send requests to 127.0.0.1. Browser requests always carry Origin or
// Sec-Fetch-Site; desktop tools and scripts do not. Without an access token they are refused.
const fromBrowser = (req) => !!req.headers.origin || (!!req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'none');

function tokenOk(req, token) {
  const given = req.headers['x-limitlight-token'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function handler(l) {
  const { id } = l;
  return (req, res) => {
    if (stopping) return json(res, 503, 'LimitLight is shutting down');
    // takeover ("count every app", src/ollama.js): LimitLight stands in for Ollama on its own port, so
    // browser requests go through with Origin untouched and Ollama's own origin check decides, as before.
    if (l.token ? !tokenOk(req, l.token) : !l.takeover && fromBrowser(req)) {
      return json(res, l.token ? 401 : 403, l.token ? 'LimitLight access token missing or wrong (X-LimitLight-Token)' : 'LimitLight refuses requests from web pages. Set an access token for this LLM to allow them.');
    }
    if ((inflight[id] || 0) >= limits.maxPerProxy || totalInflight >= limits.maxTotal) return json(res, 503, 'LimitLight proxy busy, retry shortly', { 'retry-after': '1' });
    if (Number(req.headers['content-length']) > limits.maxBodyBytes) return json(res, 413, `Request larger than ${limits.maxBodyBytes} bytes`);
    const target = new URL(l.baseUrl + req.url);
    const mod = target.protocol === 'https:' ? https : http;
    const headers = endToEnd(req.headers);
    headers.host = target.host;
    delete headers['accept-encoding']; // keep responses plain so they can be read
    delete headers['x-limitlight-token'];
    if (l.token && tokenOk({ headers: { authorization: req.headers.authorization } }, l.token)) delete headers.authorization; // ours, not the upstream's
    let reqBytes = 0;
    inflight[id] = (inflight[id] || 0) + 1;
    totalInflight++;
    lastAct[id] = Date.now();
    let done = false;
    let parser = null;
    const h = (health[id] = health[id] || { lastOkAt: null, lastError: null });
    const fail = (category) => (h.lastError = { at: Date.now(), category });
    const finish = (r) => {
      if (done) return;
      done = true;
      inflight[id] = Math.max(0, (inflight[id] || 1) - 1);
      totalInflight = Math.max(0, totalInflight - 1);
      lastAct[id] = Date.now();
      if (r) add(id, r.in, r.out, r.est, r.model);
      else changeCb(id);
    };

    const preq = mod.request(target, { method: req.method, headers }, (pres) => {
      const ok = pres.statusCode >= 200 && pres.statusCode < 300;
      if (ok) h.lastOkAt = Date.now();
      else fail(`upstream HTTP ${pres.statusCode}`);
      parser = ok ? makeParser(pres.headers['content-type'], reqBytes) : null;
      res.writeHead(pres.statusCode, endToEnd(pres.headers)); // redirects pass through, never followed
      pres.on('data', (c) => {
        if (parser) parser.push(c);
        lastAct[id] = Date.now();
      });
      // pipeline: honours backpressure (upstream pauses while the client is slow) and cleans up both ends
      pipeline(pres, res, (err) => {
        if (err && !done) fail('stream interrupted');
        finish(parser ? parser.result() : null);
      });
    });
    preq.on('socket', (s) => {
      if (!s.connecting) return;
      const t = setTimeout(() => preq.destroy(Object.assign(new Error('connect timeout'), { code: 'ECONNTIMEOUT' })), limits.connectMs);
      s.once('connect', () => clearTimeout(t));
      s.once('secureConnect', () => clearTimeout(t));
      s.once('close', () => clearTimeout(t));
    });
    preq.setTimeout(limits.idleMs, () => preq.destroy(Object.assign(new Error('upstream silent too long'), { code: 'EIDLE' })));
    preq.on('error', (e) => {
      const timeout = e.code === 'ECONNTIMEOUT' || e.code === 'EIDLE';
      if (!done) fail(timeout ? 'timeout' : res.writableEnded ? 'stream interrupted' : 'unreachable');
      if (!res.headersSent) json(res, timeout ? 504 : 502, `LimitLight proxy could not reach ${target.host}: ${e.message}`);
      else res.destroy();
      finish(parser ? parser.result() : null);
    });
    res.on('close', () => {
      if (done) return;
      // client went away first: stop the upstream (so the LLM stops generating), keep the tokens so far
      preq.destroy();
      finish(parser ? parser.result() : null);
    });
    req.on('data', (c) => {
      reqBytes += c.length;
      if (reqBytes > limits.maxBodyBytes && !done) {
        preq.destroy();
        if (!res.headersSent) json(res, 413, `Request larger than ${limits.maxBodyBytes} bytes`);
        finish(null);
      }
    });
    req.pipe(preq);
  };
}

function stop(id) {
  const s = servers.get(id);
  if (!s) return;
  try {
    s.server.close();
    s.server.closeAllConnections && s.server.closeAllConnections();
  } catch {}
  servers.delete(id);
}

function start(l, ownPorts) {
  const entry = { server: null, port: l.port, baseUrl: l.baseUrl, token: l.token || null, takeover: !!l.takeover, error: null };
  servers.set(l.id, entry);
  const v = validateTarget(l.baseUrl, ownPorts);
  if (!v.ok) {
    entry.error = v.error;
    return changeCb(l.id);
  }
  // Node only checks header/request timeouts every connectionsCheckingInterval (30 s by default)
  const server = http.createServer({ connectionsCheckingInterval: Math.max(100, Math.min(5000, limits.headersTimeoutMs / 2)) }, handler({ ...l, baseUrl: v.baseUrl }));
  server.headersTimeout = limits.headersTimeoutMs;
  server.requestTimeout = limits.requestTimeoutMs;
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 501 Not Implemented\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'));
  entry.server = server;
  server.on('error', (e) => {
    entry.error = e.code === 'EADDRINUSE' ? `Port ${l.port} is busy` : e.message;
    log.warn('[llm] server error', l.id, entry.error);
    changeCb(l.id);
  });
  server.listen(l.port, '127.0.0.1');
}

// Make running proxies match the configured list. Items: { id, port, baseUrl, token? }
function sync(list) {
  stopping = false;
  const want = new Map(list.map((l) => [l.id, l]));
  for (const id of [...servers.keys()]) {
    const l = want.get(id);
    const s = servers.get(id);
    if (!l || l.port !== s.port || l.baseUrl !== s.baseUrl || (l.token || null) !== s.token || !!l.takeover !== s.takeover) stop(id);
  }
  const ports = list.map((l) => l.port);
  for (const l of list) if (!servers.has(l.id)) start(l, ports);
}

// Health check without a paid generation: the model list. OpenAI-style first, then Ollama.
async function testUpstream(baseUrl, { signal } = {}) {
  let last = 'unreachable';
  for (const p of ['/v1/models', '/api/tags']) {
    try {
      const r = await fetch(baseUrl + p, { signal: signal || AbortSignal.timeout(5000) });
      if (r.ok) return { ok: true, detail: `Reachable (${p} answered ${r.status})` };
      last = `HTTP ${r.status} on ${p}`;
      if (r.status === 401 || r.status === 403) return { ok: true, detail: `Reachable, needs your API key (${p} answered ${r.status})` };
    } catch (e) {
      last = e.name === 'TimeoutError' ? 'no answer within 5 s' : 'unreachable';
      break;
    }
  }
  return { ok: false, detail: last };
}

function freePort(from, taken) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      if (p > 65000) return resolve(null);
      if (taken.has(p)) return tryPort(p + 1);
      const t = net.createServer();
      t.once('error', () => tryPort(p + 1));
      t.once('listening', () => t.close(() => resolve(p)));
      t.listen(p, '127.0.0.1');
    };
    tryPort(from);
  });
}

// Pill / card numbers of one record (server or model). Pure.
function view(u) {
  const d = counter(u && u.days && u.days[dayKey()]);
  const t = counter(u && u.total);
  return {
    today: d.in + d.out + d.estIn + d.estOut,
    todayIn: d.in + d.estIn,
    todayOut: d.out + d.estOut,
    todayEst: d.estIn + d.estOut > 0,
    total: t.in + t.out + t.estIn + t.estOut,
    totalIn: t.in + t.estIn,
    totalOut: t.out + t.estOut,
    totalEst: t.estIn + t.estOut > 0,
  };
}

function stats(id) {
  const u = load().llms[id];
  return {
    ...view(u),
    models: Object.entries((u && u.models) || {})
      .map(([name, m]) => ({ name, ...view(record(m)) }))
      .sort((a, b) => b.total - a.total),
  };
}

// Models installed on a server (Ollama /api/tags, else OpenAI-style /v1/models). [] if unreachable.
async function listModels(baseUrl) {
  for (const p of ['/api/tags', '/v1/models']) {
    try {
      const r = await fetch(baseUrl + p, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return modelNames(await r.json());
    } catch {
      return [];
    }
  }
  return [];
}

// Local LLM servers on their usual ports, with their models. Loopback only; ports LimitLight itself
// listens on are skipped (after "count every app" our proxy sits on Ollama's port).
const KNOWN = [
  { name: 'Ollama', baseUrl: 'http://127.0.0.1:11434', list: '/api/tags', loaded: '/api/ps' },
  { name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234', list: '/v1/models' },
  { name: 'llama.cpp', baseUrl: 'http://127.0.0.1:8080', list: '/v1/models' },
  { name: 'vLLM', baseUrl: 'http://127.0.0.1:8000', list: '/v1/models' },
];
// /api/tags + /api/ps: { models: [{ name }] }; /v1/models: { data: [{ id }] }. Pure.
const modelNames = (j) => ((j && (j.models || j.data)) || []).map((m) => m && (m.name || m.model || m.id)).filter((x) => typeof x === 'string');
async function detect(ownPorts = []) {
  const get = async (u) => {
    const r = await fetch(u, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const found = await Promise.all(
    KNOWN.filter((k) => !ownPorts.includes(Number(new URL(k.baseUrl).port))).map(async (k) => {
      try {
        const models = modelNames(await get(k.baseUrl + k.list));
        const loaded = k.loaded ? modelNames(await get(k.baseUrl + k.loaded).catch(() => null)) : [];
        return { name: k.name, baseUrl: k.baseUrl, models, loaded };
      } catch {
        return null;
      }
    })
  );
  return found.filter(Boolean);
}

function status(id) {
  const s = servers.get(id);
  const h = health[id] || {};
  return {
    port: s ? s.port : null,
    error: s ? s.error : 'Not running',
    listening: !!(s && s.server && s.server.listening),
    active: inflight[id] || 0,
    lastOkAt: h.lastOkAt || null,
    lastError: h.lastError || null,
  };
}

module.exports = {
  makeParser,
  sync,
  stop,
  freePort,
  stats,
  status,
  migrateUsage,
  reset(id) {
    delete load().llms[id];
    scheduleSave();
    changeCb(id);
  },
  // counters only (the proxy is stopped by sync); used after the "undo remove" window
  dropUsage(id) {
    delete load().llms[id];
    delete health[id];
    scheduleSave();
  },
  validateTarget,
  testUpstream,
  detect,
  modelNames,
  listModels,
  limits,
  lastActivity: (id) => ((inflight[id] || 0) > 0 ? Date.now() : lastAct[id] || 0),
  onChange: (cb) => (changeCb = cb),
  stopAll: () => {
    stopping = true; // requests arriving during shutdown get 503
    [...servers.keys()].forEach(stop);
  },
  flush: () => {
    clearTimeout(saveTimer);
    try {
      storage.write(file(), load());
    } catch {}
  },
};
