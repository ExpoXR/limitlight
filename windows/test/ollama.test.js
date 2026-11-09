require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { isUsual } = require('../src/ollama');
const llm = require('../src/llm');

test('"count every app" only applies to Ollama on its usual local address', () => {
  assert.equal(isUsual('http://localhost:11434'), true);
  assert.equal(isUsual('http://127.0.0.1:11434'), true);
  assert.equal(isUsual('http://localhost:11435'), false);
  assert.equal(isUsual('http://192.168.1.5:11434'), false);
  assert.equal(isUsual('nonsense'), false);
});

test('detect never probes ports LimitLight itself listens on', async () => {
  assert.deepEqual(await llm.detect([11434, 1234, 8080, 8000]), []);
});
