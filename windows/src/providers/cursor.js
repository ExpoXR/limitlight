const fs = require('fs');
const os = require('os');
const path = require('path');
const { log } = require('../log');
const { failure, requestSignal, rateLimited } = require('../provider-state');
const { openReadOnly, walActivity } = require('../sqlite');

const DB = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Cursor', 'User', 'globalStorage', 'state.vscdb');
let cache = { sig: '', token: null };

// Reads Cursor's own local login, read-only.
function getToken(file = DB) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return null;
  }
  const sig = `${file}:${st.mtimeMs}:${st.size}:${walActivity([file])}`;
  if (cache.token && cache.sig === sig) return cache.token;
  let token = null;
  try {
    const { db, done } = openReadOnly(file);
    try {
      const r = db.prepare("SELECT CAST(value AS TEXT) AS v FROM ItemTable WHERE key = 'cursorAuth/accessToken'").get();
      token = (r && r.v) || null;
    } finally {
      db.close();
      done();
    }
  } catch (e) {
    log('[cursor] db read failed', String(e && e.message));
  }
  cache = { sig, token };
  return token;
}

function userId(jwt) {
  try {
    const sub = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).sub || '';
    return sub.includes('|') ? sub.split('|')[1] : sub;
  } catch {
    return null;
  }
}

async function fetchCursor({ token, signal } = {}) {
  token = token || getToken();
  if (!token) return failure('not_linked', 'Not signed in to Cursor');
  const uid = userId(token);
  if (!uid) return failure('unauthorized', 'Unreadable Cursor login');
  let res;
  try {
    res = await fetch('https://cursor.com/api/usage-summary', {
      headers: { Cookie: `WorkosCursorSessionToken=${uid}%3A%3A${token}`, Accept: 'application/json' },
      signal: requestSignal(signal),
    });
  } catch {
    return failure('offline', 'Offline');
  }
  if (res.status === 401 || res.status === 403) return failure('unauthorized', 'Open Cursor to sign in again');
  if (res.status === 429) return rateLimited(res);
  if (!res.ok) return failure('unknown', `HTTP ${res.status}`);
  try {
    const j = await res.json();
    const plan = j.individualUsage && j.individualUsage.plan;
    if (!plan) return failure('invalid_response', 'No usage data');
    const pct = typeof plan.totalPercentUsed === 'number' ? plan.totalPercentUsed : plan.limit ? (plan.used / plan.limit) * 100 : 0;
    return {
      ok: true,
      plan: j.membershipType || null,
      windows: [{ label: 'Month', pct, resetsAt: j.billingCycleEnd ? Date.parse(j.billingCycleEnd) : null }],
    };
  } catch {
    return failure('invalid_response', 'Unreadable response');
  }
}

module.exports = { fetchCursor, getToken, isLinked: () => !!getToken() };
