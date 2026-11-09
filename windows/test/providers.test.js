const { NOW, readFixture, tmpDir } = require('./helpers');
const fx = (...p) => JSON.parse(readFixture(...p));
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseUsage, retryAfterMs, fetchClaude } = require('../src/claude');
const { fetchOpenRouter } = require('../src/providers/openrouter');
const { fetchCopilot } = require('../src/providers/copilot');
const { fetchGemini } = require('../src/providers/gemini');
const { fetchCursor } = require('../src/providers/cursor');

// Replace global fetch with a scripted sequence of responses (or thrown errors) for one test.
function stubFetch(t, ...replies) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    const { status = 200, body = {}, headers = {} } = r;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
  };
  t.after(() => (globalThis.fetch = real));
  return calls;
}

test('Claude usage body parses to windows with the session flag', () => {
  const r = parseUsage(JSON.parse(readFixture('claude', 'usage.json')), 'max', NOW);
  assert.deepEqual(r, {
    ok: true,
    plan: 'max',
    windows: [
      { label: '5h', pct: 42.5, resetsAt: Date.parse('2026-11-06T15:00:00Z'), session: true },
      { label: 'Week', pct: 12, resetsAt: Date.parse('2026-11-10T00:00:00Z') },
    ],
    asOf: NOW,
  });
  assert.equal(parseUsage({}, null, NOW).error.code, 'invalid_response');
});

test('Retry-After accepts seconds and HTTP dates', () => {
  assert.equal(retryAfterMs('120'), 120000);
  assert.equal(retryAfterMs(new Date(NOW + 90000).toUTCString(), NOW), 90000);
  assert.equal(retryAfterMs('0'), undefined);
  assert.equal(retryAfterMs(null), undefined);
});

test('Claude maps HTTP outcomes to error codes', async (t) => {
  const cred = path.join(tmpDir(), 'cred.json');
  fs.writeFileSync(cred, JSON.stringify({ claudeAiOauth: { accessToken: 'test-token', subscriptionType: 'pro' } }));
  stubFetch(t,
    { status: 401 },
    { status: 429, headers: { 'retry-after': '300' } },
    new TypeError('fetch failed'),
    { status: 200, body: 'not json' },
    { status: 200, body: JSON.parse(readFixture('claude', 'usage.json')) });
  assert.equal((await fetchClaude({ cred })).error.code, 'unauthorized');
  assert.deepEqual((await fetchClaude({ cred })).error, { code: 'rate_limited', message: 'Rate limited', retryAfterMs: 300000 });
  assert.equal((await fetchClaude({ cred })).error.code, 'offline');
  assert.equal((await fetchClaude({ cred })).error.code, 'invalid_response');
  const r = await fetchClaude({ cred });
  assert.equal(r.ok, true);
  assert.equal(r.plan, 'pro');
  assert.equal((await fetchClaude({ cred: path.join(tmpDir(), 'none.json') })).error.code, 'not_linked');
});

test('Claude: an expired sign-in fails without spending a rate-limited call', async (t) => {
  const cred = path.join(tmpDir(), 'cred.json');
  fs.writeFileSync(cred, JSON.stringify({ claudeAiOauth: { accessToken: 'test-token', expiresAt: NOW - 1 } }));
  const calls = stubFetch(t);
  assert.equal((await fetchClaude({ cred, now: NOW })).error.code, 'unauthorized');
  assert.equal(calls.length, 0);
});

test('OpenRouter: credits, /key fallback, bad key, offline', async (t) => {
  stubFetch(t,
    { body: fx('openrouter', 'credits.json') },
    { status: 403 }, { body: fx('openrouter', 'key.json') },
    { status: 401 },
    new TypeError('fetch failed'));
  const a = await fetchOpenRouter({ key: 'sk-or-test' });
  assert.deepEqual(a.windows, [{ label: 'Credits', pct: 25, note: '$2.50 of $10.00' }]);
  const b = await fetchOpenRouter({ key: 'sk-or-test' });
  assert.equal(b.windows[0].pct, 25);
  assert.equal(b.plan, 'key');
  assert.equal((await fetchOpenRouter({ key: 'sk-or-test' })).error.code, 'unauthorized');
  assert.equal((await fetchOpenRouter({ key: 'sk-or-test' })).error.code, 'offline');
  assert.equal((await fetchOpenRouter({ key: '' })).error.code, 'not_linked');
});

test('Copilot: quota maths and codes', async (t) => {
  stubFetch(t,
    { body: fx('copilot', 'user.json') },
    { status: 404 },
    { status: 429 },
    { body: {} });
  const r = await fetchCopilot({ token: 'ghp_test' });
  assert.equal(r.windows[0].pct, 75);
  assert.equal(r.windows[0].note, '225 of 300 requests');
  assert.equal((await fetchCopilot({ token: 'ghp_test' })).error.code, 'unauthorized');
  assert.equal((await fetchCopilot({ token: 'ghp_test' })).error.code, 'rate_limited');
  assert.equal((await fetchCopilot({ token: 'ghp_test' })).error.code, 'invalid_response');
});

test('Gemini: worst bucket wins; expiry and HTTP codes', async (t) => {
  stubFetch(t,
    { body: fx('gemini', 'loadCodeAssist.json') },
    { body: fx('gemini', 'retrieveUserQuota.json') },
    { status: 403 });
  const creds = { access_token: 'ya29.test', expiry_date: NOW + 3600000 };
  const r = await fetchGemini({ creds, now: NOW });
  assert.deepEqual(r.windows, [{ label: 'Daily', pct: 75, resetsAt: null, note: 'b' }]);
  assert.equal(r.plan, 'tier');
  assert.equal((await fetchGemini({ creds, now: NOW })).error.code, 'unauthorized');
  assert.equal((await fetchGemini({ creds: { ...creds, expiry_date: NOW - 1 }, now: NOW })).error.code, 'unauthorized');
  assert.equal((await fetchGemini({ creds: null })).error.code, 'not_linked');
});

test('429 carries the server\'s Retry-After (seconds or HTTP date) for every provider', async (t) => {
  const when = new Date(Date.now() + 120000).toUTCString();
  stubFetch(t,
    { status: 429, headers: { 'retry-after': '60' } },
    { status: 429, headers: { 'retry-after': when } },
    { status: 429 });
  const creds = { access_token: 'ya29.test' };
  assert.equal((await fetchGemini({ creds })).error.retryAfterMs, 60000);
  const hinted = (await fetchCopilot({ token: 'ghp_test' })).error;
  assert.equal(hinted.code, 'rate_limited');
  assert.ok(hinted.retryAfterMs > 100000 && hinted.retryAfterMs <= 120000);
  assert.equal((await fetchCopilot({ token: 'ghp_test' })).error.retryAfterMs, undefined);
});

test('Cursor: usage percent and codes', async (t) => {
  const jwt = ['x', Buffer.from(JSON.stringify({ sub: 'auth0|user_test' })).toString('base64url'), 'y'].join('.');
  const calls = stubFetch(t,
    { body: fx('cursor', 'usage-summary.json') },
    { status: 401 });
  const r = await fetchCursor({ token: jwt });
  assert.equal(r.windows[0].pct, 25);
  assert.match(calls[0].opts.headers.Cookie, /^WorkosCursorSessionToken=user_test%3A%3A/);
  assert.equal((await fetchCursor({ token: jwt })).error.code, 'unauthorized');
  assert.equal((await fetchCursor({ token: 'garbage' })).error.code, 'unauthorized');
});
