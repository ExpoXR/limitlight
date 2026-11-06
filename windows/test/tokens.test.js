const { NOW, tmpDir, fixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { claudeTokens, codexTokens, startOfToday } = require('../src/tokens');

function place(src, rel, mtime = NOW) {
  const root = tmpDir();
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(src, file);
  fs.utimesSync(file, mtime / 1000, mtime / 1000);
  return { root, file };
}
const touch = (file, t = NOW) => fs.utimesSync(file, t / 1000, t / 1000);
const codexEvent = (iso, input, cached, output) =>
  JSON.stringify({ timestamp: iso, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } } } }) + '\n';
const claudeEvent = (iso, id, input, output, cacheRead = 0) =>
  JSON.stringify({ type: 'assistant', timestamp: iso, requestId: `req_${id}`, message: { id: `msg_${id}`, role: 'assistant', usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead } } }) + '\n';

test('Claude: duplicates once, cache reads count as processed but not new, by event time', () => {
  const { root } = place(fixture('claude', 'session.jsonl'), 'proj/s.jsonl');
  // today: input 100 + creation 1000 + output 50 (+ 5000 cache reads); Nov 3: 500; Oct 20: outside 7 days
  assert.deepEqual(claudeTokens(root, NOW), { today: 6150, todayNew: 1150, week: 6650, weekNew: 1650 });
});

test('Codex: cumulative totals become per-event deltas (cached input split out)', () => {
  const { root } = place(fixture('codex', 'rollout.jsonl'), '2026/11/06/r.jsonl');
  assert.deepEqual(codexTokens(root, NOW), { today: 3500, todayNew: 2500, week: 3500, weekNew: 2500 });
});

test('Codex: a session crossing midnight splits between the two days', () => {
  const root = tmpDir();
  const file = path.join(root, '2026/11/05/r.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, codexEvent('2026-11-05T23:50:00Z', 1000, 0, 100) + codexEvent('2026-11-06T00:10:00Z', 1500, 0, 300));
  touch(file);
  assert.deepEqual(codexTokens(root, NOW), { today: 700, todayNew: 700, week: 1800, weekNew: 1800 });
});

test('Codex: a falling total is a counter reset, counted from zero', () => {
  const root = tmpDir();
  const file = path.join(root, '2026/11/06/r.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, codexEvent('2026-11-06T08:00:00Z', 5000, 0, 500) + codexEvent('2026-11-06T09:00:00Z', 300, 0, 20) + codexEvent('2026-11-06T09:05:00Z', 300, 0, 20));
  touch(file);
  assert.equal(codexTokens(root, NOW).today, 5500 + 320); // repeated identical total adds nothing
});

test('an old file touched today, with no new event, adds nothing today', () => {
  const root = tmpDir();
  const file = path.join(root, '2026/11/01/r.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, codexEvent('2026-11-01T10:00:00Z', 1000, 0, 0));
  touch(file);
  assert.deepEqual(codexTokens(root, NOW), { today: 0, todayNew: 0, week: 1000, weekNew: 1000 });
});

test('incremental: partial last line waits, appends are read once, re-runs are idempotent', () => {
  const root = tmpDir();
  const file = path.join(root, 'proj/s.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const line = claudeEvent('2026-11-06T10:00:00Z', 'a', 10, 5);
  fs.writeFileSync(file, line + line.slice(0, 20)); // second line half-written
  touch(file, NOW - 2000);
  assert.equal(claudeTokens(root, NOW).today, 15);
  fs.writeFileSync(file, line + claudeEvent('2026-11-06T10:01:00Z', 'b', 20, 5));
  touch(file, NOW - 1000);
  assert.equal(claudeTokens(root, NOW).today, 40);
  assert.equal(claudeTokens(root, NOW).today, 40);
  assert.equal(claudeTokens(root, NOW).today, 40);
});

test('incremental: truncated/replaced file is rebuilt, deleted file is forgotten', () => {
  const root = tmpDir();
  const file = path.join(root, 'proj/s.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, claudeEvent('2026-11-06T10:00:00Z', 'a', 100, 0) + claudeEvent('2026-11-06T10:01:00Z', 'b', 100, 0));
  touch(file, NOW - 2000);
  assert.equal(claudeTokens(root, NOW).today, 200);
  fs.writeFileSync(file, claudeEvent('2026-11-06T11:00:00Z', 'c', 7, 0)); // shorter: truncated
  touch(file, NOW - 1000);
  assert.equal(claudeTokens(root, NOW).today, 7);
  fs.rmSync(file);
  assert.equal(claudeTokens(root, NOW).today, 0);
});

test('Claude: the same message in two files (resumed session) counts once, largest reading wins', () => {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, 'proj'), { recursive: true });
  fs.writeFileSync(path.join(root, 'proj/a.jsonl'), claudeEvent('2026-11-06T10:00:00Z', 'x', 10, 1));
  fs.writeFileSync(path.join(root, 'proj/b.jsonl'), claudeEvent('2026-11-06T10:00:00Z', 'x', 10, 30) + claudeEvent('2026-11-06T10:00:00Z', 'y', 1, 1, 500));
  assert.deepEqual(claudeTokens(root, NOW), { today: 542, todayNew: 42, week: 542, weekNew: 42 });
});

test('negative or malformed counts are ignored', () => {
  const root = tmpDir();
  fs.mkdirSync(path.join(root, 'proj'), { recursive: true });
  fs.writeFileSync(path.join(root, 'proj/a.jsonl'), claudeEvent('2026-11-06T10:00:00Z', 'n', -50, 'x') + '{"assistant","usage" nope\n' + claudeEvent('bad-date', 'm', 5, 5));
  assert.equal(claudeTokens(root, NOW).today, 0);
});

test('today follows local midnight across a DST change', (t) => {
  const tz = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  t.after(() => (process.env.TZ = tz));
  // 2026-10-25: clocks go back 03:00 -> 02:00 CEST -> CET; local midnight is 2026-10-24T22:00Z (CEST)
  const now = Date.parse('2026-10-25T12:00:00Z');
  assert.equal(startOfToday(now), Date.parse('2026-10-24T22:00:00Z'));
  const root = tmpDir();
  fs.mkdirSync(path.join(root, 'proj'), { recursive: true });
  fs.writeFileSync(path.join(root, 'proj/a.jsonl'),
    claudeEvent('2026-10-24T21:59:00Z', 'before', 100, 0) + claudeEvent('2026-10-24T22:01:00Z', 'after', 10, 0) + claudeEvent('2026-10-25T01:30:00Z', 'repeated-hour', 1, 0));
  assert.deepEqual(claudeTokens(root, now), { today: 11, todayNew: 11, week: 111, weekNew: 111 });
  // spring forward: 2026-03-29 02:00 -> 03:00; local midnight is 2026-03-28T23:00Z (CET)
  assert.equal(startOfToday(Date.parse('2026-03-29T12:00:00Z')), Date.parse('2026-03-28T23:00:00Z'));
});

test('files untouched for more than 8 days are skipped', () => {
  const { root } = place(fixture('claude', 'session.jsonl'), 'proj/s.jsonl', NOW - 9 * 86400000);
  assert.deepEqual(claudeTokens(root, NOW), { today: 0, todayNew: 0, week: 0, weekNew: 0 });
});
