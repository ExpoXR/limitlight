// Hermes Agent (Nous Research): token counts from its own session database, read-only.
// state.db is SQLite in WAL mode; node:sqlite reads the WAL too (sql.js would miss recent sessions).
// Data lives in HERMES_HOME, by default %LOCALAPPDATA%\hermes on Windows and ~/.hermes in WSL.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { failure } = require('../provider-state');
const { openReadOnly, walActivity } = require('../sqlite');
const { startOfToday } = require('../tokens');
const { wslHomes } = require('../paths');

const LOCAL = [
  process.env.HERMES_HOME,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'hermes'),
  path.join(os.homedir(), '.hermes'),
].filter(Boolean);

// Every state.db found (native and WSL can both exist; their numbers are added up). WSL homes come
// from the shared path helper (running distros only, so a check never boots a WSL VM).
async function dbs() {
  const wsl = (await wslHomes()).map((h) => path.join(h, '.hermes'));
  const dirs = [...new Set([...LOCAL, ...wsl])];
  return dirs.map((d) => path.join(d, 'state.db')).filter((f) => fs.existsSync(f));
}

// One database -> { today: {in,out}, total: {in,out}, model, lastAt }. Sessions count on the day they
// started (started_at, epoch seconds). Cache reads are left out, like the "new" tokens elsewhere.
// ponytail: session totals, not per message; a session running over midnight counts for its first day.
function readDb(file, now = Date.now()) {
  const { db, done } = openReadOnly(file);
  try {
    const sum = (since) => db.prepare('SELECT COALESCE(SUM(input_tokens),0) AS i, COALESCE(SUM(output_tokens),0) AS o FROM sessions WHERE started_at >= ?').get(since);
    const t = sum(startOfToday(now) / 1000);
    const a = sum(0);
    const last = db.prepare('SELECT model, started_at FROM sessions ORDER BY started_at DESC LIMIT 1').get() || {};
    // per model, so each can be tracked on its own
    const models = db
      .prepare("SELECT COALESCE(NULLIF(model, ''), 'unknown') AS m, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(CASE WHEN started_at >= ? THEN input_tokens ELSE 0 END) AS ti, SUM(CASE WHEN started_at >= ? THEN output_tokens ELSE 0 END) AS tout FROM sessions GROUP BY m")
      .all(startOfToday(now) / 1000, startOfToday(now) / 1000);
    return { today: { in: t.i, out: t.o }, total: { in: a.i, out: a.o }, models, model: last.model || null, lastAt: last.started_at ? last.started_at * 1000 : 0 };
  } finally {
    db.close();
    done();
  }
}

async function fetchHermes({ files, now = Date.now() } = {}) {
  files = files || (await dbs());
  if (!files.length) return failure('not_linked', 'Hermes Agent not found - run hermes once');
  const r = [];
  let err = null;
  for (const f of files) {
    try {
      r.push(readDb(f, now));
    } catch (e) {
      err = e;
    }
  }
  if (!r.length) return failure('invalid_response', `Unreadable Hermes database (${(err && (err.code || err.message)) || 'unknown'})`);
  const add = (k, d) => r.reduce((n, x) => n + x[k][d], 0);
  const latest = r.reduce((a, b) => (b.lastAt > a.lastAt ? b : a));
  const c = { todayIn: add('today', 'in'), todayOut: add('today', 'out'), totalIn: add('total', 'in'), totalOut: add('total', 'out') };
  const done = (x) => ({ ...x, today: x.todayIn + x.todayOut, total: x.totalIn + x.totalOut });
  const models = {};
  for (const m of r.flatMap((x) => x.models)) {
    const p = (models[m.m] ||= { todayIn: 0, todayOut: 0, totalIn: 0, totalOut: 0 });
    p.todayIn += m.ti || 0;
    p.todayOut += m.tout || 0;
    p.totalIn += m.i || 0;
    p.totalOut += m.o || 0;
  }
  return {
    ok: true,
    plan: latest.model,
    windows: [],
    counters: done(c),
    models: Object.fromEntries(Object.entries(models).map(([k, x]) => [k, done(x)])),
    asOf: now,
  };
}

// Activity light: Hermes writes its WAL while it works.
let known = [];
dbs().then((f) => (known = f)).catch(() => {});
const lastActivity = () => walActivity(known);

module.exports = {
  fetchHermes,
  readDb,
  lastActivity,
  isLinked: async () => (known = await dbs()).length > 0,
};
