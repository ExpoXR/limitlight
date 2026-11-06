// Explicit per-provider state (plan.md §5). Pure: no Electron, no I/O, clock passed in.
//
//   status   loading   linked, first request pending, no data yet
//            current   latest request succeeded
//            stale     latest request failed, previous data kept (error says why)
//            error     latest request failed, no data to show
//            unlinked  no login / key present
//
// Adapters return { ok: true, plan, windows, asOf } or { ok: false, error: { code, message, retryAfterMs? } }.
const CODES = ['offline', 'unauthorized', 'rate_limited', 'invalid_response', 'not_linked', 'no_data', 'unknown'];

const failure = (code, message, retryAfterMs) => ({
  ok: false,
  error: { code: CODES.includes(code) ? code : 'unknown', message, ...(retryAfterMs > 0 ? { retryAfterMs } : {}) },
});

const initial = () => ({ status: 'unlinked', data: null, error: null, fetchedAt: null, dataAt: null });

// Login detected: an unlinked provider starts loading; anything else keeps what it shows.
const linked = (prev) => (prev && prev.status !== 'unlinked' ? prev : { ...initial(), status: 'loading' });

const succeeded = (prev, r, now) => ({
  status: 'current',
  data: { plan: r.plan || null, windows: r.windows || [] },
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

module.exports = { CODES, failure, initial, linked, succeeded, failed, unlink };
