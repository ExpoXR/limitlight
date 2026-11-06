require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { keys, level, prune } = require('../renderer/glow');

const prov = (id, pcts, status = 'current') => ({ id, status, windows: pcts.map((pct, i) => ({ label: `w${i}`, pct })) });

test('levels come from every window; error-only providers never glow', () => {
  const k = keys([prov('claude', [85, 30]), prov('codex', [100]), prov('cursor', [99], 'error')], 80, 95);
  assert.deepEqual([...k], [['claude:w0:warn', 'warn'], ['codex:w0:crit', 'crit']]);
  assert.equal(level(k, new Set()), 'crit');
});

test('acknowledged warnings stop glowing; text markers are not this module\'s business', () => {
  const k = keys([prov('codex', [100])], 80, 95);
  assert.equal(level(k, new Set(k.keys())), null);
});

test('rising re-arms: an acknowledged warning that turns critical glows again', () => {
  let acked = new Set(keys([prov('claude', [85])], 80, 95).keys());
  const now = keys([prov('claude', [97])], 80, 95);
  acked = prune(acked, now);
  assert.equal(level(now, acked), 'crit');
});

test('another provider reaching a level glows even if the first was acknowledged', () => {
  const acked = new Set(keys([prov('claude', [100])], 80, 95).keys());
  assert.equal(level(keys([prov('claude', [100]), prov('codex', [82])], 80, 95), acked), 'warn');
});

test('after a reset (usage drops) the acknowledgement is forgotten, so the next 100% glows again', () => {
  let acked = new Set(keys([prov('claude', [100])], 80, 95).keys());
  acked = prune(acked, keys([prov('claude', [3])], 80, 95)); // window reset
  assert.equal(acked.size, 0);
  assert.equal(level(keys([prov('claude', [100])], 80, 95), acked), 'crit');
});
