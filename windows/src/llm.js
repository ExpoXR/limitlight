// Local counting proxy for LLM servers (Ollama, LM Studio, llama.cpp, OpenAI-compatible, Anthropic-format).
// Each configured LLM gets 127.0.0.1:<port>. Requests are forwarded untouched to the real server and
// token counts are read from the responses (streaming or not). Bodies are never stored.
const http = require('http');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { userData } = require('./paths');
const { log } = require('./log');

const servers = new Map(); // id -> { server, port, baseUrl, error }
const lastAct = {}; // id -> ms of last request start/finish
const inflight = {}; // id -> count
let usage = null;
let saveTimer = null;
let changeCb = () => {};

const file = () => path.join(userData(), 'llm-usage.json');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function load() {
  if (usage) return usage;
  try {
    usage = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    usage = {};
  }
  return usage;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(file(), JSON.stringify(load()));
    } catch (e) {
      log('[llm] save failed', e.message);
    }
  }, 2000);
}

function add(id, inTok, outTok, est) {
  const u = (load()[id] = load()[id] || { total: { in: 0, out: 0 }, days: {}, est: false });
  const k = dayKey();
  const d = (u.days[k] = u.days[k] || { in: 0, out: 0 });
  d.in += inTok;
  d.out += outTok;
  u.total.in += inTok;
  u.total.out += outTok;
  if (est) u.est = true;
  const keys = Object.keys(u.days).sort();
  while (keys.length > 60) delete u.days[keys.shift()];
  scheduleSave();
  changeCb(id);
}

// ---------- response parsing ----------
function makeParser(contentType, reqBytes) {
  const wantWhole = /application\/json/i.test(contentType || '');
  let buf = '';
  let whole = '';
  let wholeSize = 0;
  let maxIn = 0;
  let maxOut = 0;
  let chunks = 0;

  const feed = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const u of [o.usage, o.message && o.message.usage, o.response && o.response.usage]) {
      if (!u || typeof u !== 'object') continue;
      maxIn = Math.max(maxIn, Number(u.prompt_tokens ?? u.input_tokens) || 0);
      maxOut = Math.max(maxOut, Number(u.completion_tokens ?? u.output_tokens) || 0);
    }
    if (typeof o.prompt_eval_count === 'number') maxIn = Math.max(maxIn, o.prompt_eval_count); // Ollama
    if (typeof o.eval_count === 'number') maxOut = Math.max(maxOut, o.eval_count);
    const c = o.choices && o.choices[0];
    if ((c && c.delta && c.delta.content) || (typeof o.response === 'string' && o.response) || (o.message && typeof o.message.content === 'string' && o.message.content) || (o.delta && o.delta.text)) chunks++;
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
      if (wantWhole && wholeSize < 8e6) {
        whole += s;
        wholeSize += s.length;
      }
      buf += s;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
      if (buf.length > 2e6) buf = ''; // runaway line
    },
    result() {
      if (buf) line(buf);
      if (!maxIn && !maxOut && wantWhole && whole) {
        try {
          feed(JSON.parse(whole));
        } catch {}
      }
      if (maxIn || maxOut) return { in: maxIn, out: maxOut, est: false };
      if (chunks > 0) return { in: Math.ceil(reqBytes / 4), out: chunks, est: true }; // no usage reported: estimate
      return null;
    },
  };
}

// ---------- proxy ----------
function handler(id, baseUrl) {
  return (req, res) => {
    let target;
    try {
      target = new URL(baseUrl.replace(/\/+$/, '') + req.url);
    } catch {
      res.writeHead(400);
      return res.end('Bad target');
    }
    const mod = target.protocol === 'https:' ? https : http;
    const headers = { ...req.headers, host: target.host };
    delete headers['accept-encoding']; // keep responses plain so they can be read
    let reqBytes = 0;
    inflight[id] = (inflight[id] || 0) + 1;
    lastAct[id] = Date.now();
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      inflight[id] = Math.max(0, (inflight[id] || 1) - 1);
      lastAct[id] = Date.now();
      if (r) add(id, r.in, r.out, r.est);
      else changeCb(id);
    };

    let parser = null;
    const preq = mod.request(target, { method: req.method, headers }, (pres) => {
      const ok = pres.statusCode >= 200 && pres.statusCode < 300;
      parser = ok ? makeParser(pres.headers['content-type'], reqBytes) : null;
      res.writeHead(pres.statusCode, pres.headers);
      pres.on('data', (c) => {
        res.write(c);
        if (parser) parser.push(c);
        lastAct[id] = Date.now();
      });
      pres.on('end', () => {
        res.end();
        finish(parser ? parser.result() : null);
      });
      pres.on('error', () => {
        res.destroy();
        finish(null);
      });
    });
    preq.on('error', (e) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: `LimitLight proxy could not reach ${target.host}: ${e.message}` }));
      } else res.destroy();
      finish(null);
    });
    res.on('close', () => {
      if (done) return;
      // client went away before the upstream finished: stop the upstream request (so the LLM stops
      // generating) and still count the tokens seen so far
      preq.destroy();
      finish(parser ? parser.result() : null);
    });
    req.on('data', (c) => (reqBytes += c.length));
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

function start(l) {
  const entry = { server: null, port: l.port, baseUrl: l.baseUrl, error: null };
  const server = http.createServer(handler(l.id, l.baseUrl));
  entry.server = server;
  server.on('error', (e) => {
    entry.error = e.code === 'EADDRINUSE' ? `Port ${l.port} is busy` : e.message;
    log('[llm] server error', l.id, entry.error);
    changeCb(l.id);
  });
  server.listen(l.port, '127.0.0.1');
  servers.set(l.id, entry);
}

// Make running proxies match the configured list.
function sync(list) {
  const want = new Map(list.map((l) => [l.id, l]));
  for (const id of [...servers.keys()]) {
    const l = want.get(id);
    const s = servers.get(id);
    if (!l || l.port !== s.port || l.baseUrl !== s.baseUrl) stop(id);
  }
  for (const l of list) if (!servers.has(l.id)) start(l);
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

function stats(id) {
  const u = load()[id];
  const d = (u && u.days[dayKey()]) || { in: 0, out: 0 };
  const t = (u && u.total) || { in: 0, out: 0 };
  return { today: d.in + d.out, todayIn: d.in, todayOut: d.out, total: t.in + t.out, totalIn: t.in, totalOut: t.out, est: !!(u && u.est) };
}

function status(id) {
  const s = servers.get(id);
  return { port: s ? s.port : null, error: s ? s.error : 'Not running' };
}

module.exports = {
  makeParser,
  sync,
  stop,
  freePort,
  stats,
  status,
  reset(id) {
    delete load()[id];
    scheduleSave();
    changeCb(id);
  },
  forget(id) {
    stop(id);
    delete load()[id];
    scheduleSave();
  },
  lastActivity: (id) => ((inflight[id] || 0) > 0 ? Date.now() : lastAct[id] || 0),
  onChange: (cb) => (changeCb = cb),
  stopAll: () => [...servers.keys()].forEach(stop),
  flush: () => {
    clearTimeout(saveTimer);
    try {
      fs.writeFileSync(file(), JSON.stringify(load()));
    } catch {}
  },
};
