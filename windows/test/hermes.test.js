const { NOW, tmpDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { fetchHermes } = require('../src/providers/hermes');

// The columns LimitLight reads from Hermes Agent's state.db (sessions table, schema v31).
function makeDb(rows) {
  const file = path.join(tmpDir(), 'state.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sessions (id TEXT PRIMARY KEY, model TEXT, started_at REAL NOT NULL, input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, cache_read_tokens INTEGER DEFAULT 0)');
  const ins = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)');
  rows.forEach((r, i) => ins.run(String(i), r.model, r.at / 1000, r.in, r.out, 999));
  return { file, db }; // left open: rows stay in the WAL, as while Hermes runs
}

test('Hermes: today and total from session rows (WAL included), latest model as plan, several DBs added', async () => {
  const a = makeDb([
    { model: 'old', at: NOW - 3 * 86400000, in: 100, out: 10 },
    { model: 'hermes-4', at: NOW - 60000, in: 50, out: 5 },
  ]);
  const b = makeDb([{ model: 'wsl', at: NOW - 3600000, in: 1, out: 1 }]);
  const r = await fetchHermes({ files: [a.file, b.file], now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.plan, 'hermes-4');
  assert.deepEqual(r.counters, { todayIn: 51, todayOut: 6, totalIn: 151, totalOut: 16, today: 57, total: 167 }); // cache reads left out
  assert.deepEqual(r.models.old, { todayIn: 0, todayOut: 0, totalIn: 100, totalOut: 10, today: 0, total: 110 }); // per model
  assert.deepEqual(r.models['hermes-4'], { todayIn: 50, todayOut: 5, totalIn: 50, totalOut: 5, today: 55, total: 55 });
  a.db.close();
  b.db.close();
});

test('Hermes: missing or unreadable database', async () => {
  assert.equal((await fetchHermes({ files: [] })).error.code, 'not_linked');
  assert.equal((await fetchHermes({ files: [path.join(tmpDir(), 'nope.db')] })).error.code, 'invalid_response');
});
