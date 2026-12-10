const fs = require('fs');
const path = require('path');
const { failure, requestSignal, rateLimited } = require('./provider-state');

const { codexDir, findHome } = require('./paths');

const ROOT = path.join(codexDir, 'sessions');
const AUTH = path.join(codexDir, 'auth.json'); // native file, watched in main.js
// The folder holding the login and/or session logs: the Windows profile's ~/.codex, or a running
// WSL distro's. `sessions` alone is enough: a keyring/auto store or an API-key login leaves no
// auth.json, but the local session logs still carry usage.
const codexHome = () => findHome('.codex', codexDir, ['auth.json', 'sessions']);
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


// Same refresh the Codex CLI does (openai/codex, codex-rs/login): POST JSON, no scope; the new tokens
// are written back so the CLI and LimitLight keep sharing one login.
const REFRESH_URL = 'https://auth.openai.com/oauth/token';
const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const SOON_MS = 5 * 60000;
const inflight = new Map();

function jwtExp(token) {
  try {
    const exp = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()).exp;
    return Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}
const readAuth = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const expiresSoon = (t, now) => {
  const exp = jwtExp(t.access_token);
  return exp !== null && exp <= now + SOON_MS;
};

// Renew the login if it needs it. Returns the tokens to use, or null (nothing changed, keep what you had).
// Refresh tokens rotate, so: look again before and after the call (the CLI may have renewed first),
// write atomically and keep every other key, and never refresh when the result could not be saved.
async function doRefresh(file, stale, reason, signal) {
  const first = readAuth(file);
  const t = first.tokens;
  if (!t || !t.refresh_token) return null;
  if (stale ? t.access_token !== stale : !expiresSoon(t, Date.now())) return t; // already renewed elsewhere
  fs.accessSync(file, fs.constants.W_OK);
  const res = await fetch(REFRESH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: t.refresh_token, refresh_reason: reason }),
    signal: requestSignal(signal),
  });
  if (!res.ok) return null;
  const body = await res.json();
  if (!body.access_token) return null;
  const cur = readAuth(file);
  if (!cur.tokens || cur.tokens.refresh_token !== t.refresh_token) return cur.tokens || null; // CLI rotated meanwhile
  const next = { ...cur.tokens, access_token: body.access_token };
  if (body.id_token) next.id_token = body.id_token;
  if (body.refresh_token) next.refresh_token = body.refresh_token;
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...cur, tokens: next, last_refresh: new Date().toISOString() }, null, 2), { mode: fs.statSync(file).mode & 0o777 });
    fs.renameSync(tmp, file);
  } catch {
    fs.rmSync(tmp, { force: true });
    // ponytail: unsaved renewal is used for this call only; the file keeps the old tokens
  }
  return next;
}
// One refresh at a time per file; any failure means "keep the current login".
function refreshTokens(file, stale, reason, signal) {
  if (!inflight.has(file)) inflight.set(file, doRefresh(file, stale, reason, signal).catch(() => null).finally(() => inflight.delete(file)));
  return inflight.get(file);
}

// Uses the Codex CLI's ChatGPT login; renews it when it is about to expire or ChatGPT rejects it.
async function fetchCodexCloud({ auth = AUTH, signal, now = Date.now() } = {}) {
  let t;
  try {
    t = readAuth(auth).tokens;
  } catch {
    return failure('not_linked', 'Not signed in');
  }
  if (!t || !t.access_token) return failure('not_linked', 'No ChatGPT login (API key only)');
  if (expiresSoon(t, now)) t = (await refreshTokens(auth, null, 'proactive_expiry', signal)) || t;
  let res;
  for (let retried = false; ; retried = true) {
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
    if (retried || (res.status !== 401 && res.status !== 403)) break;
    const renewed = await refreshTokens(auth, t.access_token, 'unauthorized_recovery', signal);
    if (!renewed || renewed.access_token === t.access_token) break;
    t = renewed;
  }
  if (res.status === 401 || res.status === 403) return failure('unauthorized', 'Login expired - run Codex once');
  if (res.status === 429) return rateLimited(res);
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
async function fetchCodexAny({ signal, auth, root, now = Date.now() } = {}) {
  if (!auth || !root) {
    const home = (await codexHome()) || codexDir;
    auth = auth || path.join(home, 'auth.json');
    root = root || path.join(home, 'sessions');
  }
  const cloud = await fetchCodexCloud({ auth, signal, now });
  if (cloud.ok) return cloud;
  const local = fetchCodex(root, now);
  if (cloud.error.code === 'not_linked') return local;
  if (local.ok && now - local.asOf < LOCAL_FRESH_MS) return local;
  return cloud;
}

module.exports = { AUTH, fetchCodex, fetchCodexCloud, fetchCodexAny, parseCloudUsage, lastRateLimits, codexHome };
