const { NOW } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const ps = require('../src/provider-state');
const { describe } = require('../src/accounts');

const ok = { ok: true, plan: 'pro', windows: [{ label: '5h', pct: 40, session: true }], asOf: NOW - 1000 };
const offline = { code: 'offline', message: 'Offline' };

test('first refresh failing -> error without data', () => {
  const s = ps.failed(ps.linked(ps.initial()), offline, NOW);
  assert.equal(s.status, 'error');
  assert.equal(s.data, null);
  assert.deepEqual(s.error, offline);
});

test('linking starts loading; success -> current with data age from asOf', () => {
  const loading = ps.linked(ps.initial());
  assert.equal(loading.status, 'loading');
  const s = ps.succeeded(loading, ok, NOW);
  assert.equal(s.status, 'current');
  assert.equal(s.dataAt, NOW - 1000);
  assert.equal(s.error, null);
  assert.equal(ps.linked(s), s); // already linked: unchanged
});

test('success then offline -> stale keeps data, error and the old data age', () => {
  const cur = ps.succeeded(ps.initial(), ok, NOW);
  const s = ps.failed(cur, offline, NOW + 60000);
  assert.equal(s.status, 'stale');
  assert.deepEqual(s.data, cur.data);
  assert.deepEqual(s.error, offline);
  assert.equal(s.dataAt, cur.dataAt);
  assert.equal(s.fetchedAt, NOW + 60000);
});

test('success after stale -> current, error cleared', () => {
  const stale = ps.failed(ps.succeeded(ps.initial(), ok, NOW), offline, NOW + 1);
  const s = ps.succeeded(stale, { ...ok, asOf: undefined }, NOW + 2);
  assert.equal(s.status, 'current');
  assert.equal(s.error, null);
  assert.equal(s.dataAt, NOW + 2);
});

test('saved data from the last run shows at once, marked as saved, and a fresh poll replaces it', () => {
  const s = ps.restored({ data: { plan: 'pro', windows: [{ label: '5h', pct: 10 }] }, dataAt: NOW - 60000, fetchedAt: NOW - 60000 });
  assert.equal(s.status, 'stale');
  assert.equal(s.error.code, 'cached');
  assert.equal(ps.succeeded(s, ok, NOW).status, 'current');
  assert.deepEqual(ps.restored({ data: 'junk' }), ps.initial());
  assert.deepEqual(ps.restored(null), ps.initial());
});

test('unlink drops cached data', () => {
  assert.deepEqual(ps.unlink(), ps.initial());
  assert.equal(ps.unlink().data, null);
});

test('failure() normalises unknown codes and only keeps positive retry hints', () => {
  assert.deepEqual(ps.failure('weird', 'x'), { ok: false, error: { code: 'unknown', message: 'x' } });
  assert.deepEqual(ps.failure('rate_limited', 'RL', 5000).error.retryAfterMs, 5000);
  assert.equal('retryAfterMs' in ps.failure('rate_limited', 'RL', 0).error, false);
});

test('accounts: offline / rate limit never ask to sign in; unauthorized does', () => {
  const cur = ps.succeeded(ps.initial(), ok, NOW);
  const stale = ps.failed(cur, offline, NOW + 4 * 60000);
  assert.deepEqual(describe(true, stale, NOW + 5 * 60000), {
    state: 'linked',
    detail: 'Linked - temporarily unavailable (Offline), showing data from 5m ago',
  });
  const rl = ps.failed(cur, { code: 'rate_limited', message: 'Rate limited', retryAt: NOW + 3 * 60000 }, NOW);
  assert.equal(describe(true, rl, NOW).detail, 'Linked - temporarily unavailable (rate limited, retry in 3m), showing data from 1m ago');
  const auth = ps.failed(cur, { code: 'unauthorized', message: 'Token expired - use Claude Code once' }, NOW);
  assert.equal(auth.status, 'stale'); // old numbers stay visible...
  assert.equal(describe(true, auth, NOW).state, 'attention'); // ...but the account asks for sign-in
  assert.deepEqual(describe(false, cur, NOW), { state: 'unlinked', detail: 'Not linked' });
  assert.equal(describe(true, ps.linked(ps.initial()), NOW).detail, 'Linked - checking...');
  assert.equal(describe(true, cur, NOW).detail, 'Linked - pro');
  const nodata = ps.failed(ps.initial(), { code: 'no_data', message: 'No usage yet - run Codex once' }, NOW);
  assert.deepEqual(describe(true, nodata, NOW), { state: 'linked', detail: 'Linked - No usage yet - run Codex once' });
});
