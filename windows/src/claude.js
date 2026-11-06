const fs = require('fs');
const os = require('os');
const path = require('path');
const { failure, requestSignal } = require('./provider-state');

const CRED = path.join(os.homedir(), '.claude', '.credentials.json');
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

// Retry-After is seconds or an HTTP date.
function retryAfterMs(h, now = Date.now()) {
  if (!h) return undefined;
  const s = Number(h);
  if (Number.isFinite(s)) return s > 0 ? s * 1000 : undefined;
  const t = Date.parse(h);
  return Number.isFinite(t) && t > now ? t - now : undefined;
}

// Read-only: never refreshes or writes credentials. Token stays in this process.
async function fetchClaude({ cred = CRED, signal } = {}) {
  let oauth;
  try {
    oauth = JSON.parse(fs.readFileSync(cred, 'utf8')).claudeAiOauth;
  } catch {
    return failure('not_linked', 'Not signed in');
  }
  if (!oauth || !oauth.accessToken) return failure('not_linked', 'Not signed in');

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
  if (res.status === 429) return failure('rate_limited', 'Rate limited', retryAfterMs(res.headers.get('retry-after')));
  if (!res.ok) return failure('unknown', `HTTP ${res.status}`);
  try {
    return parseUsage(await res.json(), oauth.subscriptionType);
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

module.exports = { fetchClaude, parseUsage, retryAfterMs };
