const fs = require('fs');
const os = require('os');
const path = require('path');
const secrets = require('./secrets');
const { PROVIDERS, byId } = require('./providers');
const { findCli, freshPath } = require('./paths');

// The sign-in script. Pure. Opened through the Windows shell (not spawned with our std handles), so
// the console it gets has real keyboard input and paste works at prompts like "Paste code here".
// Runs the exact CLI found (`call` so an npm .cmd shim returns to the script and `pause` still
// shows errors), with its own folder first on PATH. A literal % in a folder must be doubled, or cmd
// would expand it when setting PATH.
function loginScript(p, cliPath, pathValue) {
  const clean = (s) => String(s).replace(/"/g, ''); // a quote would end the set value
  // always a Windows path, so split on \ even when LimitLight's tests run on another OS
  const combined = `${clean(path.win32.dirname(cliPath))};${clean(pathValue)}`.replace(/%/g, '%%');
  return [
    '@echo off',
    'chcp 65001 >nul', // the script is UTF-8: non-ASCII folders in PATH must survive
    `title LimitLight - ${p.name} sign-in`,
    `set "PATH=${combined}"`,
    `call "${clean(cliPath)}"${p.loginArgs ? ' ' + p.loginArgs : ''}`,
    'echo.',
    'echo LimitLight picks up the sign-in by itself. You can close this window.',
    'pause',
    '',
  ].join('\r\n');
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
      cliFound: p.cli ? !!(await findCli(p.cli)) : true,
      loginHint: p.loginHint || null,
      local: !!p.local,
      // per-model tracking (Ollama app): models seen in the data, and the ones tracked on the pill
      perModel: !!p.perModel,
      usedModels: (s && s.data && s.data.models) || {},
      models: cfg.models || {},
      group: !!cfg.group,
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

// Opens a visible terminal running the official login command (CLI providers only), in the user's
// default terminal (Windows Terminal on Windows 11). Earlier versions spawned `cmd /c start` with
// ignored stdio; `start` handed the NUL handles on, so the CLI could not read typed or pasted input.
async function connect(id) {
  const { shell } = require('electron');
  const p = byId[id];
  if (!p || p.kind !== 'cli') return null;
  const cliPath = await findCli(p.cli, { fresh: true });
  if (!cliPath) {
    shell.openExternal(p.installUrl);
    return { opened: 'install' };
  }
  const file = path.join(os.tmpdir(), `limitlight-${p.id}-login.cmd`);
  fs.writeFileSync(file, loginScript(p, cliPath, await freshPath()));
  const err = await shell.openPath(file);
  return err ? { opened: null, error: err } : { opened: 'login' };
}

module.exports = { statusAll, connect, describe, loginScript };
