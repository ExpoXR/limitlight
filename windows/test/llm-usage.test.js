require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrateUsage } = require('../src/llm');

test('v1 usage migrates to v2: exact rows stay exact, ever-estimated rows become estimates', () => {
  const v1 = {
    'llm:a': { total: { in: 10, out: 20 }, days: { '2026-11-06': { in: 1, out: 2 } }, est: false },
    'llm:b': { total: { in: 5, out: 6 }, days: { '2026-11-06': { in: 5, out: 6 } }, est: true },
    'llm:bad': 'nope',
  };
  assert.deepEqual(migrateUsage(v1), {
    schemaVersion: 2,
    llms: {
      'llm:a': { total: { in: 10, out: 20, estIn: 0, estOut: 0 }, days: { '2026-11-06': { in: 1, out: 2, estIn: 0, estOut: 0 } } },
      'llm:b': { total: { in: 0, out: 0, estIn: 5, estOut: 6 }, days: { '2026-11-06': { in: 0, out: 0, estIn: 5, estOut: 6 } } },
    },
  });
});

test('v2 passes through untouched; garbage becomes empty v2', () => {
  const v2 = { schemaVersion: 2, llms: {} };
  assert.equal(migrateUsage(v2), v2);
  assert.deepEqual(migrateUsage(null), { schemaVersion: 2, llms: {} });
  assert.deepEqual(migrateUsage([1, 2]), { schemaVersion: 2, llms: {} });
});
