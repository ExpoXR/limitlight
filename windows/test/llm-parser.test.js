const { readFixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeParser } = require('../src/llm');
const { modelNames } = require('../src/local-servers');

function parse(contentType, body, reqBytes = 0, chunk = 7) {
  const p = makeParser(contentType, reqBytes);
  // split at odd sizes so lines straddle chunk boundaries
  for (let i = 0; i < body.length; i += chunk) p.push(Buffer.from(body.slice(i, i + chunk)));
  return p.result();
}

test('OpenAI JSON usage', () => {
  assert.deepEqual(parse('application/json', readFixture('llm', 'openai.json')), { in: 10, out: 20, est: false, model: null });
});

test('OpenAI SSE with final usage chunk', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'openai.sse')), { in: 12, out: 2, est: false, model: null });
});

test('Anthropic events: input from message_start, output from message_delta', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'anthropic.sse')), { in: 25, out: 40, est: false, model: null });
});

test('Ollama stream final counts', () => {
  assert.deepEqual(parse('application/x-ndjson', readFixture('llm', 'ollama.ndjson')), { in: 30, out: 7, est: false, model: 'test-model' });
});

test('no usage: estimated at ~4 characters per token (request bytes, streamed text), malformed lines ignored', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'nousage.sse'), 400), { in: 100, out: 1, est: true, model: null }); // "abc"
  const long = Array.from({ length: 10 }, () => 'data: {"choices":[{"delta":{"content":"word "}}]}\n\n').join('');
  assert.deepEqual(parse('text/event-stream', long, 0), { in: 0, out: 13, est: true, model: null }); // 50 characters, not 10 chunks
});

test('nothing countable yields null', () => {
  assert.equal(parse('text/plain', 'hello\nworld\n'), null);
});

test('model lists: Ollama /api/tags and /api/ps, OpenAI-style /v1/models', () => {
  assert.deepEqual(modelNames({ models: [{ name: 'llama3.2:latest' }, { model: 'qwen3:4b' }] }), ['llama3.2:latest', 'qwen3:4b']);
  assert.deepEqual(modelNames({ data: [{ id: 'gpt-oss-20b' }] }), ['gpt-oss-20b']);
  assert.deepEqual(modelNames(null), null);
  assert.deepEqual(modelNames({ object: 'list', data: null }), []); // Ollama without models
  assert.deepEqual(modelNames({ models: null }), []);
  assert.equal(modelNames({ error: 'Unexpected endpoint or method. (GET /api/tags)' }), null); // LM Studio, HTTP 200
});
