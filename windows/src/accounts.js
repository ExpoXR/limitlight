const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const secrets = require('./secrets');
const { PROVIDERS, byId } = require('./providers');

const run = (file, args, env) =>
  new Promise((res) => execFile(file, args, { windowsHide: true, timeout: 5000, ...(env ? { env } : {}) }, (err, out) => res(err ? null : String(out))));

// PATH as Windows has it now (machine, then user), not as it was when LimitLight started: a CLI
// installed since then is found, and the sign-in terminal can run it. .NET expands %VARS% and,
// with UTF-8 output, keeps non-ASCII folders (C:\Users\Jürgen) intact; `reg query` does neither.
// Cached for 30 s.
const PS_PATH = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')";
let pathCache = { at: 0, value: '' };
async function freshPath({ fresh = false } = {}) {
  if (!fresh && Date.now() - pathCache.at < 30000) return pathCache.value;
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_PATH]);
  const value = (out || '').trim().split(';').filter(Boolean).join(';') || process.env.PATH || '';
  pathCache = { at: Date.now(), value };
  return value;
}

// `where` per CLI is cached for 30 s too: the account list reloads on focus, tab change and summary.
const found = new Map(); // cli -> { at, ok }
async function cliFound(cli, { fresh = false } = {}) {
  if (!cli) return true;
  const c = found.get(cli);
  if (!fresh && c && Date.now() - c.at < 30000) return c.ok;
  const ok = (await run('where', [cli], { ...process.env, PATH: await freshPath({ fresh }) })) !== null;
  found.set(cli, { at: Date.now(), ok });
  return ok;
}

// The sign-in script. Pure. Opened through the Windows shell (not spawned with our std handles), so
// the console it gets has real keyboard input and paste works at prompts like "Paste code here".
function loginScript(p, pathValue) {
  return [
    '@echo off',
    'chcp 65001 >nul', // the script is UTF-8: non-ASCII folders in PATH must survive
    `title LimitLight - ${p.name} sign-in`,
    `set "PATH=${String(pathValue).replace(/"/g, '')}"`,
    p.loginCmd,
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
      cliFound: await cliFound(p.cli),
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
  if (!(await cliFound(p.cli, { fresh: true }))) {
    shell.openExternal(p.installUrl);
    return { opened: 'install' };
  }
  const file = path.join(os.tmpdir(), `limitlight-${p.id}-login.cmd`);
  fs.writeFileSync(file, loginScript(p, await freshPath()));
  const err = await shell.openPath(file);
  return err ? { opened: null, error: err } : { opened: 'login' };
}

module.exports = { statusAll, connect, describe, loginScript };
