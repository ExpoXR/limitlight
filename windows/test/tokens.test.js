const { NOW, tmpDir, fixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { claudeTokens, codexTokens } = require('../src/tokens');

function place(src, rel, mtime) {
  const root = tmpDir();
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(src, file);
  fs.utimesSync(file, mtime / 1000, mtime / 1000);
  return root;
}

test('Claude: dedupes messages, counts input+output+cache creation, by event time', async () => {
  const root = place(fixture('claude', 'session.jsonl'), 'proj/s.jsonl', NOW);
  // today: 100+50+1000 (duplicate skipped, cache reads excluded); week adds 200+300; 2026-10-20 is outside 7d
  assert.deepEqual(await claudeTokens(root, NOW), { today: 1150, week: 1650 });
});

test('Claude: files untouched for 7 days are skipped', async () => {
  const root = place(fixture('claude', 'session.jsonl'), 'proj/s.jsonl', NOW - 8 * 86400000);
  assert.deepEqual(await claudeTokens(root, NOW), { today: 0, week: 0 });
});

// Characterises current behaviour: the whole session total lands on the file's mtime day.
// W4 replaces this with per-event deltas (plan.md §7.2).
test('Codex: last cumulative total minus cached input, attributed by file mtime', () => {
  const today = place(fixture('codex', 'rollout.jsonl'), '2026/11/06/r.jsonl', NOW);
  assert.deepEqual(codexTokens(today, NOW), { today: 2500, week: 2500 });
  const older = place(fixture('codex', 'rollout.jsonl'), '2026/11/06/r.jsonl', NOW - 2 * 86400000);
  assert.deepEqual(codexTokens(older, NOW), { today: 0, week: 2500 });
});
