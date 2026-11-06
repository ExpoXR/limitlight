// Secondary data: local token totals (today / 7d). Cached per file by mtime+size.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

const DAY = 86400000;
const claudeCache = new Map(); // file -> {sig, entries:[[ts,tok]]}
const codexCache = new Map(); // file -> {sig, tok}

function startOfToday(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function walk(dir, depth, cb) {
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0) walk(p, depth - 1, cb);
    } else if (e.name.endsWith('.jsonl')) cb(p);
  }
}

async function claudeEntries(file, st) {
  const sig = `${st.mtimeMs}:${st.size}`;
  const c = claudeCache.get(file);
  if (c && c.sig === sig) return c.entries;
  const entries = [];
  const seen = new Set();
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
    try {
      const o = JSON.parse(line);
      const u = o.message && o.message.usage;
      if (!u) continue;
      const key = (o.message.id || '') + (o.requestId || '');
      if (key && seen.has(key)) continue;
      seen.add(key);
      const tok = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0);
      const ts = Date.parse(o.timestamp);
      if (tok && ts) entries.push([ts, tok]);
    } catch {}
  }
  claudeCache.set(file, { sig, entries });
  return entries;
}

async function claudeTokens(root = path.join(os.homedir(), '.claude', 'projects'), now = Date.now()) {
  const t0 = startOfToday(now);
  const files = [];
  walk(root, 2, (f) => {
    try {
      const st = fs.statSync(f);
      if (now - st.mtimeMs < 7 * DAY) files.push([f, st]);
    } catch {}
  });
  let today = 0;
  let week = 0;
  for (const [f, st] of files) {
    for (const [ts, tok] of await claudeEntries(f, st)) {
      if (ts >= now - 7 * DAY) week += tok;
      if (ts >= t0) today += tok;
    }
  }
  return { today, week };
}

function codexFileTokens(file, st) {
  const sig = `${st.mtimeMs}:${st.size}`;
  const c = codexCache.get(file);
  if (c && c.sig === sig) return c.tok;
  let tok = 0;
  try {
    const fd = fs.openSync(file, 'r');
    const len = Math.min(st.size, 512 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"total_token_usage"')) continue;
      try {
        const o = JSON.parse(lines[i]);
        const t = o.payload && o.payload.info && o.payload.info.total_token_usage;
        if (t) {
          // cached input is re-read context, not new spend
          tok = (t.input_tokens || 0) - (t.cached_input_tokens || 0) + (t.output_tokens || 0);
          break;
        }
      } catch {}
    }
  } catch {}
  codexCache.set(file, { sig, tok });
  return tok;
}

function codexTokens(root = path.join(os.homedir(), '.codex', 'sessions'), now = Date.now()) {
  const t0 = startOfToday(now);
  let today = 0;
  let week = 0;
  walk(root, 3, (f) => {
    try {
      const st = fs.statSync(f);
      if (now - st.mtimeMs >= 7 * DAY) return;
      const tok = codexFileTokens(f, st);
      week += tok;
      if (st.mtimeMs >= t0) today += tok;
    } catch {}
  });
  return { today, week };
}

module.exports = { claudeTokens, codexTokens };
