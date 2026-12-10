const fs = require('fs');
const os = require('os');
const path = require('path');
const { failure, requestSignal, rateLimited } = require('../provider-state');
const { findHome } = require('../paths');

const GEMINI_DIR = path.join(os.homedir(), '.gemini');
const CRED = path.join(GEMINI_DIR, 'oauth_creds.json'); // native file, watched in main.js
// The folder holding the login: the Windows profile's ~/.gemini, or a running WSL distro's.
const geminiHome = () => findHome('.gemini', GEMINI_DIR, ['oauth_creds.json']);
const API = 'https://cloudcode-pa.googleapis.com/v1internal';

const readCreds = (dir) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'oauth_creds.json'), 'utf8'));
  } catch {
    return null;
  }
};
const creds = async () => readCreds((await geminiHome()) || GEMINI_DIR);

async function post(method, token, body, signal) {
  return fetch(`${API}:${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: requestSignal(signal),
  });
}

// Read-only: never refreshes the token (Gemini CLI does that when you run it).
const httpFail = (res) =>
  res.status === 401 || res.status === 403
    ? failure('unauthorized', 'Token expired - run gemini once')
    : res.status === 429
      ? rateLimited(res)
      : failure('unknown', `HTTP ${res.status}`);

async function fetchGemini({ creds: c, now = Date.now(), signal } = {}) {
  if (c === undefined) c = await creds();
  if (!c || !c.access_token) return failure('not_linked', 'Not linked');
  if (c.expiry_date && c.expiry_date < now) return failure('unauthorized', 'Token expired - run gemini once');
  let la, q;
  try {
    la = await post('loadCodeAssist', c.access_token, { metadata: { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' } }, signal);
  } catch {
    return failure('offline', 'Offline');
  }
  if (!la.ok) return httpFail(la);
  try {
    const lj = await la.json();
    const cp = lj.cloudaicompanionProject;
    const project = typeof cp === 'object' && cp ? cp.id : cp;
    try {
      q = await post('retrieveUserQuota', c.access_token, project ? { project } : {}, signal);
    } catch {
      return failure('offline', 'Offline');
    }
    if (!q.ok) return httpFail(q);
    const buckets = ((await q.json()).buckets || []).filter((b) => typeof b.remainingFraction === 'number');
    if (!buckets.length) return failure('invalid_response', 'No quota data');
    const worst = buckets.reduce((a, b) => (b.remainingFraction < a.remainingFraction ? b : a));
    return {
      ok: true,
      plan: lj.currentTier && lj.currentTier.id ? String(lj.currentTier.id).replace(/^.*-/, '') : null,
      windows: [{ label: 'Daily', pct: (1 - worst.remainingFraction) * 100, resetsAt: worst.resetTime ? Date.parse(worst.resetTime) : null, note: worst.modelId }],
    };
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

module.exports = { CRED, fetchGemini, geminiHome, isLinked: async () => !!(await creds())?.access_token };
