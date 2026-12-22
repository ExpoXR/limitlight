// Per-provider backoff for rate-limited (HTTP 429) endpoints. Pure (no Electron), clock passed in.
//
// fail() -> wait 60s, 120s, 240s, 480s, then 600s max; a larger Retry-After from the server extends it.
// ok()   -> the next poll may go ahead, but the provider stays "calm" for 30 minutes: polls keep at
//           least twice the wait that worked (floor()), and strikes are kept, so a new 429 escalates
//           instead of starting over. Without this, an endpoint that allows one call per ~2 minutes
//           answered every other 60 s poll with 429 (seen on Claude's usage endpoint).
const MIN_MS = 60 * 1000;
const MAX_MS = 10 * 60 * 1000; // Claude's usage endpoint is reported to stay limited below ~10 min
const RETRY_AFTER_CAP_MS = 60 * 60 * 1000;
const CALM_MS = 30 * 60 * 1000;

const state = new Map(); // id -> { until, strikes, lastWait, calmUntil }

// Returns the wait in ms that was just applied.
function fail(id, retryAfterMs, now = Date.now()) {
  const s = state.get(id) || { until: 0, strikes: 0, lastWait: 0, calmUntil: 0 };
  s.strikes += 1;
  const exp = Math.min(MAX_MS, MIN_MS * 2 ** (s.strikes - 1));
  const hinted = Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? Math.min(retryAfterMs, RETRY_AFTER_CAP_MS) : 0;
  const wait = Math.max(exp, hinted);
  s.until = now + wait;
  s.lastWait = wait;
  s.calmUntil = 0;
  state.set(id, s);
  return wait;
}

function ok(id, now = Date.now()) {
  const s = state.get(id);
  if (!s) return;
  if (s.calmUntil && now >= s.calmUntil) return void state.delete(id); // calm period passed cleanly
  s.until = 0;
  if (!s.calmUntil) s.calmUntil = now + CALM_MS;
}

// Forget everything (new account, unlinked).
function reset(id) {
  state.delete(id);
}

// ms left before this provider may be polled again (0 = go ahead)
function remaining(id, now = Date.now()) {
  const s = state.get(id);
  return s ? Math.max(0, s.until - now) : 0;
}

// Minimum poll spacing while calming down after rate limits (0 = normal interval)
function floor(id, now = Date.now()) {
  const s = state.get(id);
  return s && s.calmUntil > now ? Math.min(MAX_MS, s.lastWait * 2) : 0;
}

// Survive restarts: a restarted app must not hit a rate-limited endpoint straight away.
const snapshot = () => Object.fromEntries(state);
function restore(snap, now = Date.now()) {
  for (const [id, s] of Object.entries(snap || {})) {
    if (s && Number.isFinite(s.strikes) && (s.until > now || s.calmUntil > now)) state.set(id, { until: s.until || 0, strikes: s.strikes, lastWait: s.lastWait || 0, calmUntil: s.calmUntil || 0 });
  }
}

module.exports = { fail, ok, reset, remaining, floor, snapshot, restore, CALM_MS, MAX_MS };
