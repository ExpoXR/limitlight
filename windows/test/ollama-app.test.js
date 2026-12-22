const { NOW, tmpDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { fetchOllamaApp, parseTs } = require('../src/providers/ollama-app');

test('Ollama app timestamps: go-sqlite3 text with zone, CURRENT_TIMESTAMP (UTC), numbers', () => {
  assert.equal(parseTs('2026-11-06 13:00:00.123456789+01:00'), Date.parse('2026-11-06T12:00:00.123Z'));
  assert.equal(parseTs('2026-11-06 12:00:00'), Date.parse('2026-11-06T12:00:00Z'));
  assert.equal(parseTs('2026-11-06 13:00:00+0100'), Date.parse('2026-11-06T12:00:00Z'));
  assert.equal(parseTs(1762430400), 1762430400000);
  assert.ok(Number.isNaN(parseTs('nonsense')));
});

test('Ollama app: estimated tokens from its chat history (WAL included), today vs total, latest model', () => {
  const file = path.join(tmpDir(), 'db.sqlite');
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', thinking TEXT NOT NULL DEFAULT '', model_name TEXT, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)");
  const ins = db.prepare('INSERT INTO messages (chat_id, role, content, thinking, model_name, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('a', 'user', 'x'.repeat(40), '', null, '2026-11-03 10:00:00.5+00:00'); // 3 days ago: 10 in
  ins.run('a', 'assistant', 'y'.repeat(80), '', 'llama3.2', '2026-11-03 10:00:05+00:00'); // 20 out
  ins.run('b', 'user', 'x'.repeat(8), '', null, '2026-11-06 11:59:00.123456789+00:00'); // today: 2 in
  ins.run('b', 'assistant', 'y'.repeat(12), 'z'.repeat(4), 'qwen3:4b', '2026-11-06 11:59:30+00:00'); // 4 out (thinking counts)
  ins.run('b', 'system', 'ignored', '', null, '2026-11-06 11:59:00');
  const r = fetchOllamaApp({ file, now: NOW });
  db.close();
  assert.equal(r.ok, true);
  assert.equal(r.plan, 'qwen3:4b');
  assert.deepEqual(r.counters, { todayIn: 2, todayOut: 4, totalIn: 12, totalOut: 24, today: 6, total: 36, todayEst: true, totalEst: true });
  // per model: each prompt belongs to the model that answered it
  assert.deepEqual(r.models['llama3.2'], { todayIn: 0, todayOut: 0, totalIn: 10, totalOut: 20, today: 0, total: 30, todayEst: true, totalEst: true });
  assert.deepEqual(r.models['qwen3:4b'], { todayIn: 2, todayOut: 4, totalIn: 2, totalOut: 4, today: 6, total: 6, todayEst: true, totalEst: true });
});

test('Ollama app: missing database', () => {
  assert.equal(fetchOllamaApp({ file: null }).error.code, 'not_linked');
});
