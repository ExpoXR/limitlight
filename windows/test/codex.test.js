const { NOW, tmpDir, fixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fetchCodex } = require('../src/codex');

function sessions() {
  const root = tmpDir();
  const day = path.join(root, '2026', '11', '06');
  fs.mkdirSync(day, { recursive: true });
  fs.copyFileSync(fixture('codex', 'rollout.jsonl'), path.join(day, 'rollout-test.jsonl'));
  return root;
}

test('newest rate_limits event wins and windows map by size', () => {
  const r = fetchCodex(sessions(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.plan, 'plus');
  assert.deepEqual(r.windows, [
    { label: '5h', pct: 35, resetsAt: 1793980800000, session: true },
    { label: 'Week', pct: 20, resetsAt: 1794441600000 },
  ]);
  assert.equal(r.asOf, Date.parse('2026-11-06T09:00:00Z'));
});

test('a window that already reset reads 0%', () => {
  const r = fetchCodex(sessions(), Date.parse('2026-11-06T17:00:00Z'));
  assert.deepEqual(r.windows[0], { label: '5h', pct: 0, resetsAt: null, session: true });
  assert.equal(r.windows[1].pct, 20);
});

test('missing folder and empty history are reported', () => {
  assert.equal(fetchCodex(path.join(tmpDir(), 'nope'), NOW).error.code, 'not_linked');
  assert.equal(fetchCodex(tmpDir(), NOW).error.code, 'no_data');
});
