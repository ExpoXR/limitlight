const fs = require('fs');
const os = require('os');
const path = require('path');
const { failure, requestSignal } = require('./provider-state');

const ROOT = path.join(os.homedir(), '.codex', 'sessions');
const AUTH = path.join(os.homedir(), '.codex', 'auth.json');
// Same endpoint the Codex CLI reads for its own /status. Unofficial: shape may change.
const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const LOCAL_FRESH_MS = 15 * 60000;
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

// file -> { sig, value }: polling every second must not re-read 512 KB tails of unchanged files
const cache = new Map();

function lastRateLimitsCached(file) {
  const st = fs.statSync(file);
  const sig = `${st.mtimeMs}:${st.size}`;
  const c = cache.get(file);
  if (c && c.sig === sig) return c.value;
  const value = lastRateLimits(file);
  cache.set(file, { sig, value });
  if (cache.size > 64) cache.delete(cache.keys().next().value);
  return value;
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
      const r = lastRateLimitsCached(f);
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

// ---------- cloud (account-wide: also counts Codex running on other machines or servers) ----------
function cloudWindow(w, now) {
  if (!w || typeof (w.used_percent ?? w.usedPercent) !== 'number') return null;
  const secs = w.limit_window_seconds ?? w.limitWindowSeconds;
  const at = w.reset_at ?? w.resetAt;
  const after = w.reset_after_seconds ?? w.resetAfterSeconds;
  const session = !(secs > 36000); // 5 h window (unknown length: treat as the short one)
  return {
    label: session ? '5h' : 'Week',
    pct: w.used_percent ?? w.usedPercent,
    resetsAt: at ? at * 1000 : Number.isFinite(after) ? now + after * 1000 : null,
    ...(session ? { session: true } : {}),
  };
}

function parseCloudUsage(j, now = Date.now()) {
  const rl = j && (j.rate_limit || j.rateLimit);
  const ws = rl ? [cloudWindow(rl.primary_window || rl.primaryWindow, now), cloudWindow(rl.secondary_window || rl.secondaryWindow, now)].filter(Boolean) : [];
  if (!ws.length) return failure('invalid_response', 'No Codex usage in response');
  ws.sort((a, b) => (b.session ? 1 : 0) - (a.session ? 1 : 0));
  return { ok: true, plan: j.plan_type || j.planType || null, windows: ws, asOf: now };
}

// Read-only: uses the Codex CLI's ChatGPT login, never refreshes or writes it.
async function fetchCodexCloud({ auth = AUTH, signal, now = Date.now() } = {}) {
  let t;
  try {
    t = JSON.parse(fs.readFileSync(auth, 'utf8')).tokens;
  } catch {
    return failure('not_linked', 'Not signed in');
  }
  if (!t || !t.access_token) return failure('not_linked', 'No ChatGPT login (API key only)');
  let res;
  try {
    res = await fetch(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${t.access_token}`,
        ...(t.account_id ? { 'ChatGPT-Account-Id': t.account_id } : {}),
        Accept: 'application/json',
        'User-Agent': 'LimitLight',
      },
      signal: requestSignal(signal),
    });
  } catch {
    return failure('offline', 'Offline');
  }
  if (res.status === 401 || res.status === 403) return failure('unauthorized', 'Login expired - run Codex once');
  if (res.status === 429) return failure('rate_limited', 'Rate limited', Number(res.headers.get('retry-after')) * 1000 || undefined);
  if (!res.ok) return failure('unknown', `HTTP ${res.status}`);
  try {
    return parseCloudUsage(await res.json(), now);
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

// Cloud first: it is account-wide, so Codex running on a server or another PC moves the numbers.
// Local session logs are the fallback when there is no ChatGPT login, or when the cloud call fails
// while this PC's logs are fresh (Codex running here right now).
async function fetchCodexAny({ signal, auth, root = ROOT, now = Date.now() } = {}) {
  const cloud = await fetchCodexCloud({ auth, signal, now });
  if (cloud.ok) return cloud;
  const local = fetchCodex(root, now);
  if (cloud.error.code === 'not_linked') return local;
  if (local.ok && now - local.asOf < LOCAL_FRESH_MS) return local;
  return cloud;
}

module.exports = { fetchCodex, fetchCodexCloud, fetchCodexAny, parseCloudUsage, lastRateLimits };
