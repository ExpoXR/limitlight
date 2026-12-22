const fs = require('fs');
const path = require('path');
const { failure, requestSignal, retryAfterMs, rateLimited } = require('./provider-state');
const { log } = require('./log');

const { claudeDir, findHome, findCli, runCli, online } = require('./paths');

const CRED = path.join(claudeDir, '.credentials.json'); // native file, watched in main.js
// The folder holding the login: the Windows profile's ~/.claude, or a running WSL distro's.
const claudeHome = () => findHome('.claude', claudeDir, ['.credentials.json']);
const URL = 'https://api.anthropic.com/api/oauth/usage';

function win(label, w, session) {
  if (!w || typeof w.utilization !== 'number') return null;
  return { label, pct: w.utilization, resetsAt: w.resets_at ? Date.parse(w.resets_at) : null, ...(session ? { session: true } : {}) };
}

// Usage endpoint body -> result; pure.
function parseUsage(j, plan, now = Date.now()) {
  const windows = [win('5h', j && j.five_hour, true), win('Week', j && j.seven_day)].filter(Boolean);
  if (!windows.length) return failure('invalid_response', 'No usage data');
  return { ok: true, plan: plan || null, windows, asOf: now };
}

// Access tokens last about 8 hours and only Claude Code renews them, so without a recent Claude Code
// session every start of LimitLight found an expired one. `claude auth status` makes the official,
// unmodified CLI renew and save its own login (checked with 2.1.355); it sends no prompt and uses no
// quota. LimitLight itself never touches the refresh token.
let renewTried = 0;
async function renewLogin() {
  if (!(await online('api.anthropic.com'))) return 'offline';
  const cli = await findCli('claude');
  if (!cli || Date.now() - renewTried < 60000) return;
  renewTried = Date.now();
  const r = await runCli(cli, ['auth', 'status', '--json']);
  log('[claude] login renewal via Claude Code', r.ok ? 'ran' : 'failed');
}

const readLogin = (cred) => {
  try {
    return JSON.parse(fs.readFileSync(cred, 'utf8')).claudeAiOauth || null;
  } catch {
    return null;
  }
};

// Read-only: never writes credentials. Token stays in this process.
// A login inside WSL is not renewed: the Windows CLI would renew the Windows profile's login instead.
async function fetchClaude({ cred, signal, now = Date.now(), renew } = {}) {
  if (!cred) cred = path.join((await claudeHome()) || claudeDir, '.credentials.json');
  if (!renew && cred === CRED) renew = renewLogin;
  let oauth = readLogin(cred);
  if (!oauth || !oauth.accessToken) return failure('not_linked', 'Not signed in');
  // Still expired after that: don't spend a rate-limited call on a sure 401.
  const expired = () => oauth.expiresAt && oauth.expiresAt < now;
  if (expired()) {
    const why = renew && (await renew());
    oauth = readLogin(cred) || oauth;
    if (expired()) return why === 'offline' ? failure('offline', 'Offline') : failure('unauthorized', 'Sign-in expired - sign in again in Settings');
  }

  let res;
  try {
    res = await fetch(URL, {
      headers: { Authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: requestSignal(signal),
    });
  } catch {
    return failure('offline', 'Offline');
  }
  if (res.status === 401) return failure('unauthorized', 'Token expired - use Claude Code once');
  if (res.status === 429) return rateLimited(res);
  if (!res.ok) return failure('unknown', `HTTP ${res.status}`);
  try {
    return parseUsage(await res.json(), oauth.subscriptionType);
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

module.exports = { fetchClaude, parseUsage, retryAfterMs, CRED, claudeHome };
