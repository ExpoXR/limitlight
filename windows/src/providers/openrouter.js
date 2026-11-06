const secrets = require('../secrets');
const { failure, requestSignal } = require('../provider-state');

const BASE = 'https://openrouter.ai/api/v1';
const money = (n) => `$${Number(n).toFixed(2)}`;

async function call(p, key, signal) {
  return fetch(BASE + p, { headers: { Authorization: `Bearer ${key}` }, signal: requestSignal(signal) });
}

async function fetchOpenRouter({ key = secrets.get('openrouter'), signal } = {}) {
  if (!key) return secrets.unreadable('openrouter') ? failure('unauthorized', 'Saved key unreadable - paste it again') : failure('not_linked', 'Not linked');
  try {
    let r = await call('/credits', key, signal);
    if (r.ok) {
      const d = (await r.json()).data || {};
      const total = Number(d.total_credits) || 0;
      const used = Number(d.total_usage) || 0;
      return { ok: true, plan: 'credits', windows: [{ label: 'Credits', pct: total > 0 ? (used / total) * 100 : 0, note: `${money(used)} of ${money(total)}` }] };
    }
    if (r.status === 401) return failure('unauthorized', 'Invalid API key');
    if (r.status === 429) return failure('rate_limited', 'Rate limited');
    // /credits may need a management key; fall back to the key's own limit
    r = await call('/key', key, signal);
    if (r.status === 401) return failure('unauthorized', 'Invalid API key');
    if (r.status === 429) return failure('rate_limited', 'Rate limited');
    if (!r.ok) return failure('unknown', `HTTP ${r.status}`);
    const d = (await r.json()).data || {};
    const used = Number(d.usage) || 0;
    const limit = d.limit == null ? null : Number(d.limit);
    return {
      ok: true,
      plan: d.is_free_tier ? 'free' : 'key',
      windows: [{ label: 'Credits', pct: limit ? (used / limit) * 100 : null, note: limit ? `${money(used)} of ${money(limit)}` : `${money(used)} used` }],
    };
  } catch (e) {
    return e instanceof SyntaxError ? failure('invalid_response', 'Unreadable response') : failure('offline', 'Offline');
  }
}

module.exports = { fetchOpenRouter, isLinked: () => secrets.has('openrouter') };
