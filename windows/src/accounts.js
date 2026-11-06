const { execFile, spawn } = require('child_process');
const secrets = require('./secrets');
const { PROVIDERS, byId } = require('./providers');

function cliFound(cli) {
  if (!cli) return Promise.resolve(true);
  return new Promise((res) => execFile('where', [cli], { windowsHide: true }, (err) => res(!err)));
}

const mins = (ms) => Math.max(1, Math.round(ms / 60000));

// Account row state from a provider state. Only a rejected login asks the user to sign in again;
// offline, rate limits and odd responses are temporary and retried automatically. Pure.
function describe(linked, s, now = Date.now()) {
  if (!linked) return { state: 'unlinked', detail: 'Not linked' };
  if (!s || s.status === 'loading' || s.status === 'unlinked') return { state: 'linked', detail: 'Linked - checking...' };
  if (s.status === 'current') return { state: 'linked', detail: s.data.plan ? `Linked - ${s.data.plan}` : 'Linked' };
  const e = s.error || { code: 'unknown', message: 'Needs attention' };
  if (e.code === 'unauthorized' || e.code === 'not_linked') return { state: 'attention', detail: e.message };
  if (e.code === 'no_data') return { state: 'linked', detail: `Linked - ${e.message}` };
  if (e.code === 'cached') return { state: 'linked', detail: `Linked - showing saved data from ${mins(now - (s.dataAt || now))}m ago, updating soon` };
  const why = e.code === 'rate_limited' && e.retryAt ? `rate limited, retry in ${mins(e.retryAt - now)}m` : e.message;
  const age = s.status === 'stale' && s.dataAt ? `, showing data from ${mins(now - s.dataAt)}m ago` : '';
  return { state: 'linked', detail: `Linked - temporarily unavailable (${why})${age}` };
}

// One row per provider for the settings UI.
async function statusAll(states, userCfg, tokens = {}) {
  const out = [];
  for (const p of PROVIDERS) {
    const linked = !!(await p.isLinked());
    const s = states[p.id];
    const cfg = (userCfg && userCfg[p.id]) || {};
    const { state, detail } = describe(linked, s);
    out.push({
      id: p.id,
      name: p.name,
      kind: p.kind,
      beta: !!p.beta,
      help: p.help || null,
      placeholder: p.placeholder || null,
      color: cfg.color || p.color,
      defaultColor: p.color,
      enabled: cfg.enabled !== false,
      hasSecret: secrets.has(p.id),
      cliFound: p.cli ? await cliFound(p.cli) : true,
      state,
      detail,
      status: s ? s.status : 'unlinked',
      errorCode: s && s.error ? s.error.code : null,
      retryAt: s && s.error ? s.error.retryAt || null : null,
      dataAt: s ? s.dataAt : null,
      tokens: p.tokens ? tokens[p.id] || null : null,
    });
  }
  return out;
}

// Opens a visible terminal running the official login command (CLI providers only).
async function connect(id) {
  const p = byId[id];
  if (!p || p.kind !== 'cli') return null;
  if (!(await cliFound(p.cli))) {
    require('electron').shell.openExternal(p.installUrl);
    return { opened: 'install' };
  }
  spawn('cmd.exe', ['/c', 'start', '', 'cmd', '/k', p.loginCmd], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return { opened: 'login' };
}

module.exports = { statusAll, connect, describe };
