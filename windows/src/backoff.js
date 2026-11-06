// Per-provider backoff for rate-limited (HTTP 429) endpoints.
// fail() -> wait 60s, 120s, 240s, then 300s max; a larger Retry-After from the server extends the wait.
// ok() clears it. Pure module (no electron) so it can be tested with plain node.
const MIN_MS = 60 * 1000;
const MAX_MS = 5 * 60 * 1000;
const RETRY_AFTER_CAP_MS = 60 * 60 * 1000;

const state = new Map(); // id -> { until, strikes }

// Returns the wait in ms that was just applied.
function fail(id, retryAfterMs, now = Date.now()) {
  const s = state.get(id) || { until: 0, strikes: 0 };
  s.strikes += 1;
  const exp = Math.min(MAX_MS, MIN_MS * 2 ** (s.strikes - 1));
  const hinted = Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? Math.min(retryAfterMs, RETRY_AFTER_CAP_MS) : 0;
  const wait = Math.max(exp, hinted);
  s.until = now + wait;
  state.set(id, s);
  return wait;
}

function ok(id) {
  state.delete(id);
}

// ms left before this provider may be polled again (0 = go ahead)
function remaining(id, now = Date.now()) {
  const s = state.get(id);
  return s ? Math.max(0, s.until - now) : 0;
}

module.exports = { fail, ok, remaining };
