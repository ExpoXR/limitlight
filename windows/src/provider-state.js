// Explicit per-provider state (plan.md §5). Pure: no Electron, no I/O, clock passed in.
//
//   status   loading   linked, first request pending, no data yet
//            current   latest request succeeded
//            stale     latest request failed, previous data kept (error says why)
//            error     latest request failed, no data to show
//            unlinked  no login / key present
//
// Adapters return { ok: true, plan, windows, asOf } or { ok: false, error: { code, message, retryAfterMs? } }.
const CODES = ['offline', 'unauthorized', 'rate_limited', 'invalid_response', 'not_linked', 'no_data', 'cached', 'unknown'];

const failure = (code, message, retryAfterMs) => ({
  ok: false,
  error: { code: CODES.includes(code) ? code : 'unknown', message, ...(retryAfterMs > 0 ? { retryAfterMs } : {}) },
});

const initial = () => ({ status: 'unlinked', data: null, error: null, fetchedAt: null, dataAt: null });

// Login detected: an unlinked provider starts loading; anything else keeps what it shows.
const linked = (prev) => (prev && prev.status !== 'unlinked' ? prev : { ...initial(), status: 'loading' });

const succeeded = (prev, r, now) => ({
  status: 'current',
  data: { plan: r.plan || null, windows: r.windows || [], ...(r.counters ? { counters: r.counters } : {}), ...(r.models ? { models: r.models } : {}) },
  error: null,
  fetchedAt: now,
  dataAt: r.asOf || now,
});

// error: { code, message, retryAt? }
const failed = (prev, error, now) =>
  prev && prev.data
    ? { status: 'stale', data: prev.data, error, fetchedAt: now, dataAt: prev.dataAt }
    : { status: 'error', data: null, error, fetchedAt: now, dataAt: null };

const unlink = initial;

// Last good data saved by the previous run: shown at once (marked as saved) until a fresh poll lands.
const restored = (saved) =>
  saved && saved.data && Array.isArray(saved.data.windows)
    ? { status: 'stale', data: saved.data, error: { code: 'cached', message: 'Saved from last run' }, fetchedAt: saved.fetchedAt || null, dataAt: saved.dataAt || null }
    : initial();

// Retry-After is seconds or an HTTP date; anything else (or a past date) means no hint.
function retryAfterMs(h, now = Date.now()) {
  if (!h) return undefined;
  const s = Number(h);
  if (Number.isFinite(s)) return s > 0 ? s * 1000 : undefined;
  const t = Date.parse(h);
  return Number.isFinite(t) && t > now ? t - now : undefined;
}
// 429 from any provider, with the server's Retry-After when it sent one.
const rateLimited = (res) => failure('rate_limited', 'Rate limited', retryAfterMs(res.headers.get('retry-after')));

// Network calls end on the poller's abort or after 10 s, whichever comes first.
const requestSignal = (signal, ms = 10000) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

module.exports = { CODES, failure, retryAfterMs, rateLimited, initial, linked, succeeded, failed, unlink, restored, requestSignal };
