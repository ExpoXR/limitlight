const { execFile } = require('child_process');
const secrets = require('../secrets');
const { failure, requestSignal, rateLimited } = require('../provider-state');
const { findCli } = require('../paths');

let ghCache = { at: 0, token: null };

// Find gh with the fresh PATH (and known install folders), so a gh installed after LimitLight
// started is still used, then run the exact binary.
async function ghToken() {
  if (Date.now() - ghCache.at < 60000) return ghCache.token;
  const gh = await findCli('gh');
  const token = gh
    ? await new Promise((res) => execFile(gh, ['auth', 'token'], { windowsHide: true, timeout: 5000 }, (err, out) => res(err ? null : String(out).trim() || null)))
    : null;
  ghCache = { at: Date.now(), token };
  return token;
}

const getToken = async () => secrets.get('copilot') || (await ghToken());

async function fetchCopilot({ token, signal } = {}) {
  token = token || (await getToken());
  if (!token) return secrets.unreadable('copilot') ? failure('unauthorized', 'Saved token unreadable - paste it again') : failure('not_linked', 'Not linked');
  let res;
  try {
    res = await fetch('https://api.github.com/copilot_internal/user', {
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/json',
        'Editor-Version': 'vscode/1.99.0',
        'User-Agent': 'GitHubCopilotChat/0.26.7',
      },
      signal: requestSignal(signal),
    });
  } catch {
    return failure('offline', 'Offline');
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) return failure('unauthorized', 'Token rejected or no Copilot plan');
  if (res.status === 429) return rateLimited(res);
  if (!res.ok) return failure('unknown', `HTTP ${res.status}`);
  try {
    const j = await res.json();
    const q = j.quota_snapshots && j.quota_snapshots.premium_interactions;
    if (!q) return failure('invalid_response', 'No quota data');
    const reset = j.quota_reset_date ? Date.parse(j.quota_reset_date) : null;
    const pct = q.unlimited ? 0 : typeof q.percent_remaining === 'number' ? 100 - q.percent_remaining : q.entitlement ? ((q.entitlement - q.remaining) / q.entitlement) * 100 : 0;
    const note = q.unlimited ? 'Unlimited' : q.entitlement ? `${Math.max(0, q.entitlement - q.remaining)} of ${q.entitlement} requests` : undefined;
    return { ok: true, plan: j.copilot_plan || null, windows: [{ label: 'Month', pct, resetsAt: reset, note }] };
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

module.exports = { fetchCopilot, isLinked: async () => !!(await getToken()) };
