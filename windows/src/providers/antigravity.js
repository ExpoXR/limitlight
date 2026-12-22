// Google Antigravity (app, IDE and CLI share one account quota). Read only through the official CLI's
// own report, `agy usage --json` (1.5.22+): Google's terms do not allow other software to use
// Antigravity's sign-in directly, so LimitLight never looks for its tokens or its internal server.
const { failure } = require('../provider-state');
const { findCli, runCli, online } = require('../paths');

const agy = async (args, timeout) => {
  const cli = await findCli('agy');
  return cli ? runCli(cli, args, { timeout, env: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } }) : { ok: false, out: '' };
};

// The login lives in the Windows Credential Manager, so the CLI is asked (exit code 0 = signed in).
// The account list asks every few seconds: a yes is kept 5 minutes, a no 10 seconds.
let login = { at: 0, ok: false, asking: null };
function isLinked() {
  if (login.asking) return login.asking;
  if (Date.now() - login.at < (login.ok ? 300000 : 10000)) return Promise.resolve(login.ok);
  login.asking = agy(['login', '--status']).then(({ ok }) => {
    login = { at: Date.now(), ok, asking: null };
    return ok;
  });
  return login.asking;
}

const forgetLogin = () => (login.at = 0); // Re-check: ask again now

// 'Week' | '5h' | null, from the bucket's window, else its id and name.
function windowOf(b) {
  const s = b.window || `${b.id} ${b.name}`;
  return /week/i.test(s) ? 'Week' : /5.?h|five.?hour|session/i.test(s) ? '5h' : null;
}

// Report -> result; pure. Each model group (Gemini, Claude and GPT, ...) has its own limits: the
// fullest one is shown per window, with its name, as for Gemini.
function parseUsage(text, now = Date.now()) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return failure('invalid_response', 'Unreadable agy report');
  }
  const groups = j && j.status === 'SUCCESS' && j.command && j.command.data && j.command.data.groups;
  const worst = {};
  for (const g of Array.isArray(groups) ? groups : []) {
    for (const b of g.buckets || []) {
      const label = windowOf(b);
      if (!label || b.disabled || typeof b.remaining_fraction !== 'number') continue;
      const pct = Math.min(100, Math.max(0, (1 - b.remaining_fraction) * 100));
      if (!worst[label] || pct > worst[label].pct) worst[label] = { label, pct, resetsAt: Date.parse(b.reset_time) || null, note: g.name };
    }
  }
  const windows = [worst['5h'] && { ...worst['5h'], session: true }, worst.Week].filter(Boolean);
  return windows.length ? { ok: true, plan: null, windows, asOf: now } : failure('invalid_response', 'No quota data');
}

async function fetchAntigravity() {
  const r = await agy(['usage', '--json'], 60000);
  if (r.ok) return parseUsage(r.out);
  if (!(await online('antigravity.google'))) return failure('offline', 'Offline');
  return failure('unknown', 'agy gave no usage report - run "agy update"');
}

module.exports = { fetchAntigravity, parseUsage, isLinked, forgetLogin };
