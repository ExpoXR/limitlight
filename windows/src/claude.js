const fs = require('fs');
const path = require('path');
const { failure, requestSignal, retryAfterMs, rateLimited } = require('./provider-state');

const { claudeDir, findHome } = require('./paths');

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

// Read-only: never refreshes or writes credentials. Token stays in this process.
async function fetchClaude({ cred, signal, now = Date.now() } = {}) {
  if (!cred) cred = path.join((await claudeHome()) || claudeDir, '.credentials.json');
  let oauth;
  try {
    oauth = JSON.parse(fs.readFileSync(cred, 'utf8')).claudeAiOauth;
  } catch {
    return failure('not_linked', 'Not signed in');
  }
  if (!oauth || !oauth.accessToken) return failure('not_linked', 'Not signed in');
  // Expired: Claude Code renews it on its next run. Don't spend a rate-limited call on a sure 401.
  if (oauth.expiresAt && oauth.expiresAt < now) return failure('unauthorized', 'Sign-in expired - open Claude Code once');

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
