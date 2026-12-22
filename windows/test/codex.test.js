const { NOW, tmpDir, fixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fetchCodex } = require('../src/codex');

function sessions() {
  const root = tmpDir();
  const day = path.join(root, '2026', '11', '06');
  fs.mkdirSync(day, { recursive: true });
  fs.copyFileSync(fixture('codex', 'rollout.jsonl'), path.join(day, 'rollout-test.jsonl'));
  return root;
}

test('newest rate_limits event wins and windows map by size', () => {
  const r = fetchCodex(sessions(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.plan, 'plus');
  assert.deepEqual(r.windows, [
    { label: '5h', pct: 35, resetsAt: 1793980800000, session: true },
    { label: 'Week', pct: 20, resetsAt: 1794441600000 },
  ]);
  assert.equal(r.asOf, Date.parse('2026-11-06T09:00:00Z'));
});

test('a window that already reset reads 0%', () => {
  const r = fetchCodex(sessions(), Date.parse('2026-11-06T17:00:00Z'));
  assert.deepEqual(r.windows[0], { label: '5h', pct: 0, resetsAt: null, session: true });
  assert.equal(r.windows[1].pct, 20);
});

test('missing folder and empty history are reported', () => {
  assert.equal(fetchCodex(path.join(tmpDir(), 'nope'), NOW).error.code, 'not_linked');
  assert.equal(fetchCodex(tmpDir(), NOW).error.code, 'no_data');
});

test('an unchanged rollout file is not read again (1 s polling stays cheap)', () => {
  const root = sessions();
  const file = path.join(root, '2026', '11', '06', 'rollout-test.jsonl');
  const t = NOW / 1000; // whole seconds: utimes cannot restore sub-millisecond mtimes
  fs.utimesSync(file, t, t);
  assert.equal(fetchCodex(root, NOW).windows[0].pct, 35);
  fs.writeFileSync(file, 'x'.repeat(fs.statSync(file).size)); // same size, unreadable content...
  fs.utimesSync(file, t, t); // ...and same mtime: must come from the cache
  assert.equal(fetchCodex(root, NOW).windows[0].pct, 35);
  fs.appendFileSync(file, '\n'); // changed: re-read, finds nothing usable
  assert.equal(fetchCodex(root, NOW).error.code, 'no_data');
});

// ---------- cloud ----------
const { fetchCodexCloud, fetchCodexAny, parseCloudUsage } = require('../src/codex');

function stubFetch(t, ...replies) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    const r = replies.shift();
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body || {}), { status: r.status || 200, headers: r.headers || {} });
  };
  t.after(() => (globalThis.fetch = real));
  return calls;
}
function authFile(tokens = { access_token: 'test-access', account_id: 'acct-test' }) {
  const f = path.join(tmpDir(), 'auth.json');
  fs.writeFileSync(f, JSON.stringify({ OPENAI_API_KEY: null, tokens }));
  return f;
}
const usageBody = JSON.parse(fs.readFileSync(fixture('codex', 'wham-usage.json'), 'utf8'));

test('cloud usage maps windows by length, reset_at or reset_after_seconds', () => {
  assert.deepEqual(parseCloudUsage(usageBody, NOW), {
    ok: true,
    plan: 'pro',
    windows: [
      { label: '5h', pct: 61, resetsAt: 1793980800000, session: true },
      { label: 'Week', pct: 22, resetsAt: NOW + 3600000 },
    ],
    asOf: NOW,
  });
  assert.equal(parseCloudUsage({ rateLimit: { primaryWindow: { usedPercent: 5, limitWindowSeconds: 604800 } } }, NOW).windows[0].label, 'Week');
  assert.equal(parseCloudUsage({}, NOW).error.code, 'invalid_response');
});

test('cloud call sends the Codex login and maps HTTP codes', async (t) => {
  const auth = authFile();
  const calls = stubFetch(t, { body: usageBody }, { status: 401 }, { status: 429, headers: { 'retry-after': '120' } });
  assert.equal((await fetchCodexCloud({ auth, now: NOW })).windows[0].pct, 61);
  assert.equal(calls[0].url, 'https://chatgpt.com/backend-api/wham/usage');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer test-access');
  assert.equal(calls[0].opts.headers['ChatGPT-Account-Id'], 'acct-test');
  assert.equal((await fetchCodexCloud({ auth, now: NOW })).error.code, 'unauthorized');
  assert.deepEqual((await fetchCodexCloud({ auth, now: NOW })).error, { code: 'rate_limited', message: 'Rate limited', retryAfterMs: 120000 });
  assert.equal((await fetchCodexCloud({ auth: authFile(null), now: NOW })).error.code, 'not_linked');
});

test('cloud wins over local logs (Codex running on a server still moves the numbers)', async (t) => {
  stubFetch(t, { body: usageBody });
  const r = await fetchCodexAny({ auth: authFile(), root: sessions(), now: NOW });
  assert.equal(r.windows[0].pct, 61); // local logs say 35
});

test('no ChatGPT login (API key users): local logs are used', async () => {
  const r = await fetchCodexAny({ auth: authFile(null), root: sessions(), now: NOW });
  assert.equal(r.windows[0].pct, 35);
});

test('cloud failing: fresh local logs are used, old ones are not passed off as current', async (t) => {
  stubFetch(t, new TypeError('fetch failed'), new TypeError('fetch failed'));
  const fresh = await fetchCodexAny({ auth: authFile(), root: sessions(), now: Date.parse('2026-11-06T09:10:00Z') });
  assert.equal(fresh.windows[0].pct, 35); // log event 10 minutes old
  const old = await fetchCodexAny({ auth: authFile(), root: sessions(), now: NOW }); // 3 hours old
  assert.equal(old.error.code, 'offline');
});

// ---- renewing the login ----
const jwt = (exp) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;
const oldTokens = (exp = 1000) => ({ id_token: 'old-id', access_token: jwt(exp), refresh_token: 'old-refresh', account_id: 'acct-test' });
const renewed = { body: { access_token: 'new-access', refresh_token: 'new-refresh', id_token: 'new-id' } };
const saved = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('expired Codex login is renewed, saved with other keys kept, and used', async (t) => {
  const auth = authFile(oldTokens());
  const j = saved(auth);
  fs.writeFileSync(auth, JSON.stringify({ ...j, auth_mode: 'chatgpt' }));
  const calls = stubFetch(t, renewed, { body: usageBody });
  assert.equal((await fetchCodexCloud({ auth, now: NOW })).windows[0].pct, 61);
  assert.equal(calls[0].url, 'https://auth.openai.com/oauth/token');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { client_id: 'app_EMoamEEZ73f0CkXaXp7hrann', grant_type: 'refresh_token', refresh_token: 'old-refresh', refresh_reason: 'proactive_expiry' });
  assert.equal(calls[1].opts.headers.Authorization, 'Bearer new-access');
  const f = saved(auth);
  assert.deepEqual(f.tokens, { id_token: 'new-id', access_token: 'new-access', refresh_token: 'new-refresh', account_id: 'acct-test' });
  assert.equal(f.auth_mode, 'chatgpt');
  assert.equal(f.OPENAI_API_KEY, null);
  assert.ok(Date.parse(f.last_refresh) > 0);
});

test('a 401 renews once and retries once', async (t) => {
  const auth = authFile(oldTokens(Math.floor(NOW / 1000) + 3600));
  const calls = stubFetch(t, { status: 401 }, renewed, { body: usageBody });
  assert.equal((await fetchCodexCloud({ auth, now: NOW })).ok, true);
  assert.equal(JSON.parse(calls[1].opts.body).refresh_reason, 'unauthorized_recovery');
  assert.equal(calls[2].opts.headers.Authorization, 'Bearer new-access');
});

test('a failed renewal leaves the login file untouched', async (t) => {
  const auth = authFile(oldTokens());
  const before = fs.readFileSync(auth, 'utf8');
  stubFetch(t, { status: 400, body: { error: 'invalid_grant' } }, { status: 401 });
  assert.equal((await fetchCodexCloud({ auth, now: NOW })).error.code, 'unauthorized');
  assert.equal(fs.readFileSync(auth, 'utf8'), before);
});

test('a login the Codex CLI already renewed is used without calling the server', async (t) => {
  const auth = authFile(oldTokens(Math.floor(Date.now() / 1000) + 3600));
  const calls = stubFetch(t, { body: usageBody });
  // fetch sees an expired view (now far ahead) but the file is fresh by the real clock
  assert.equal((await fetchCodexCloud({ auth, now: Date.now() + 2 * 3600000 })).ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://chatgpt.com/backend-api/wham/usage');
});
