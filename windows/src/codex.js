const fs = require('fs');
const os = require('os');
const path = require('path');
const { failure } = require('./provider-state');

const ROOT = path.join(os.homedir(), '.codex', 'sessions');
const TAIL = 512 * 1024;

function desc(dir) {
  try {
    return fs.readdirSync(dir).sort().reverse();
  } catch {
    return [];
  }
}

// newest rollout files first (by date dir + filename), capped
function recentFiles(root, max) {
  const out = [];
  for (const y of desc(root))
    for (const m of desc(path.join(root, y)))
      for (const d of desc(path.join(root, y, m))) {
        const dir = path.join(root, y, m, d);
        for (const f of desc(dir)) {
          if (!f.endsWith('.jsonl')) continue;
          out.push(path.join(dir, f));
          if (out.length >= max) return out;
        }
      }
  return out;
}

function readTail(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const len = Math.min(size, TAIL);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function lastRateLimits(file) {
  const lines = readTail(file).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l.includes('"rate_limits"') || !l.includes('"primary"')) continue;
    try {
      const o = JSON.parse(l);
      const rl = o.payload && o.payload.rate_limits;
      if (rl && (rl.primary || rl.secondary)) return { rl, ts: Date.parse(o.timestamp) || 0 };
    } catch {}
  }
  return null;
}

function win(label, w, now, session) {
  if (!w || typeof w.used_percent !== 'number') return null;
  const resetsAt = w.resets_at ? w.resets_at * 1000 : null;
  // window already rolled over since last log event -> usage is back to 0
  const expired = resetsAt !== null && resetsAt < now;
  return { label, pct: expired ? 0 : w.used_percent, resetsAt: expired ? null : resetsAt, ...(session ? { session: true } : {}) };
}

function fetchCodex(root = ROOT, now = Date.now()) {
  if (!fs.existsSync(root)) return failure('not_linked', 'Codex not found');
  try {
    const files = recentFiles(root, 8)
      .map((f) => ({ f, m: fs.statSync(f).mtimeMs }))
      .sort((a, b) => b.m - a.m);
    let best = null;
    for (const { f } of files) {
      const r = lastRateLimits(f);
      if (r && (!best || r.ts > best.ts)) best = r;
      if (best && best.ts) break; // newest-modified file with data wins
    }
    if (!best) return failure('no_data', 'No usage yet - run Codex once');
    // codex logs mark each window with window_minutes; map by size, not name
    const wins = [best.rl.primary, best.rl.secondary].filter(Boolean);
    const five = wins.find((w) => w.window_minutes <= 600) || null;
    const week = wins.find((w) => w.window_minutes > 600) || null;
    const windows = [win('5h', five, now, true), win('Week', week, now)].filter(Boolean);
    if (!windows.length) return failure('invalid_response', 'Unreadable Codex usage');
    return { ok: true, plan: best.rl.plan_type || null, windows, asOf: best.ts };
  } catch {
    return failure('unknown', 'Read error');
  }
}

module.exports = { fetchCodex, lastRateLimits };
