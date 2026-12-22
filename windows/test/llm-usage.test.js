require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const file = path.join(process.env.LIMITLIGHT_USER_DATA, 'llm-usage.json');
function statsWith(content) {
  fs.writeFileSync(file, content);
  delete require.cache[require.resolve('../src/llm')];
  return require('../src/llm').stats('llm:a');
}

test('saved counters are read back; a damaged or foreign file starts at zero', () => {
  const c = { in: 10, out: 20, estIn: 1, estOut: 0 };
  const s = statsWith(JSON.stringify({ schemaVersion: 2, llms: { 'llm:a': { total: c, days: {} } } }));
  assert.deepEqual([s.total, s.totalIn, s.totalOut, s.totalEst], [31, 11, 20, true]);
  for (const bad of ['null', '[1,2]', '{"schemaVersion":2}', 'not json']) assert.equal(statsWith(bad).total, 0);
});
