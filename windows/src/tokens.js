// Local token totals for Claude Code and Codex (plan.md §7), built from a per-file ledger.
//
// Every usage event becomes an entry { eventId?, timestamp, input, cached, output }:
//   input  = new input tokens (Claude: input + cache creation; Codex: input - cached input)
//   cached = input re-read from the prompt cache
//   output = output tokens
// "processed" = input + cached + output (all tokens the model handled); "new" = input + output.
// Totals come from each event's own timestamp, never from file modification times:
//   today = since local midnight (DST-safe: Date#setHours), week = rolling 7 x 24 h.
//
// Files are indexed incrementally: an append-only log is read from where the last pass stopped,
// a truncated or replaced file is re-read, deleted files are forgotten, and entries older than
// the 7-day window plus one day are pruned. Re-running is idempotent; a restart gives the same totals.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DAY = 86400000;
const KEEP_MS = 8 * DAY;
const CHUNK = 4 * 1024 * 1024;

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

const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0); // malformed or negative counts -> 0

// ---------- line parsers (pure) ----------
// Claude Code: one line per assistant message part; the same message id can repeat (streamed parts,
// resumed sessions copying history), deduplicated at aggregation time.
function claudeLine(line, idx) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  const u = o.message && o.message.usage;
  const timestamp = Date.parse(o.timestamp);
  if (!u || !timestamp) return;
  const e = {
    eventId: o.message.id || o.requestId ? `${o.message.id || ''}:${o.requestId || ''}` : null,
    timestamp,
    input: num(u.input_tokens) + num(u.cache_creation_input_tokens),
    cached: num(u.cache_read_input_tokens),
    output: num(u.output_tokens),
  };
  if (e.input + e.cached + e.output) idx.entries.push(e);
}

// Codex: token_count events carry the session's cumulative total; each event's delta is attributed
// to that event's timestamp. A total that goes down means the counter restarted: count it from zero.
function codexLine(line, idx) {
  if (!line.includes('"total_token_usage"')) return;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  const t = o.payload && o.payload.info && o.payload.info.total_token_usage;
  const timestamp = Date.parse(o.timestamp);
  if (!t || !timestamp) return;
  const cur = { input: num(t.input_tokens), cached: num(t.cached_input_tokens), output: num(t.output_tokens) };
  const last = idx.last || { input: 0, cached: 0, output: 0 };
  const reset = cur.input < last.input || cur.cached < last.cached || cur.output < last.output;
  const base = reset ? { input: 0, cached: 0, output: 0 } : last;
  idx.last = cur;
  const dCached = cur.cached - base.cached;
  const e = { timestamp, input: Math.max(0, cur.input - base.input - dCached), cached: dCached, output: cur.output - base.output };
  if (e.input + e.cached + e.output) idx.entries.push(e);
}

// ---------- incremental file index ----------
// idx: { ino, size, mtimeMs, offset, entries, last? }
function indexFile(file, st, idx, parseLine) {
  if (!idx || st.ino !== idx.ino || st.size < idx.offset) idx = { ino: st.ino, size: 0, mtimeMs: 0, offset: 0, entries: [] };
  if (st.size === idx.size && st.mtimeMs === idx.mtimeMs) return idx;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    while (idx.offset < st.size) {
      const len = Math.min(CHUNK, st.size - idx.offset);
      const buf = Buffer.alloc(len);
      const got = fs.readSync(fd, buf, 0, len, idx.offset);
      const end = buf.lastIndexOf(10, got - 1); // last complete line; a partial tail waits for next time
      if (end < 0) {
        if (got === CHUNK) idx.offset += got; // a single line longer than CHUNK is not usage data
        break;
      }
      for (const line of buf.toString('utf8', 0, end).split('\n')) if (line) parseLine(line, idx);
      idx.offset += end + 1;
      if (got < len) break;
    }
  } catch {
    // unreadable right now (locked, vanished): keep what we have and retry next pass
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  idx.size = st.size;
  idx.mtimeMs = st.mtimeMs;
  return idx;
}

function makeSource(defaultRoot, depth, parseLine) {
  const cache = new Map(); // file -> idx
  return (root = defaultRoot, now = Date.now()) => {
    const seen = new Set();
    walk(root, depth, (f) => {
      let st;
      try {
        st = fs.statSync(f);
      } catch {
        return;
      }
      if (now - st.mtimeMs >= KEEP_MS) return; // untouched for 8 days: holds no event in the window
      seen.add(f);
      const idx = indexFile(f, st, cache.get(f), parseLine);
      idx.entries = idx.entries.filter((e) => e.timestamp >= now - KEEP_MS);
      cache.set(f, idx);
    });
    for (const f of cache.keys()) if (!seen.has(f)) cache.delete(f);
    return aggregate([...cache.values()].flatMap((i) => i.entries), now);
  };
}

// Same event seen twice (repeated message id): keep the largest reading of it.
function aggregate(entries, now) {
  const byId = new Map();
  const loose = [];
  for (const e of entries) {
    if (!e.eventId) loose.push(e);
    else {
      const prev = byId.get(e.eventId);
      if (!prev || e.input + e.cached + e.output > prev.input + prev.cached + prev.output) byId.set(e.eventId, e);
    }
  }
  const t0 = startOfToday(now);
  const w0 = now - 7 * DAY;
  const out = { today: 0, todayNew: 0, week: 0, weekNew: 0 };
  for (const e of [...loose, ...byId.values()]) {
    if (e.timestamp > now || e.timestamp < w0) continue;
    const all = e.input + e.cached + e.output;
    const fresh = e.input + e.output;
    out.week += all;
    out.weekNew += fresh;
    if (e.timestamp >= t0) {
      out.today += all;
      out.todayNew += fresh;
    }
  }
  return out;
}

const claudeTokens = makeSource(path.join(os.homedir(), '.claude', 'projects'), 2, claudeLine);
const codexTokens = makeSource(path.join(os.homedir(), '.codex', 'sessions'), 3, codexLine);

module.exports = { claudeTokens, codexTokens, startOfToday, aggregate, claudeLine, codexLine, indexFile, makeSource };
