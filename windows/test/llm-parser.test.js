const { readFixture } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeParser } = require('../src/llm');

function parse(contentType, body, reqBytes = 0, chunk = 7) {
  const p = makeParser(contentType, reqBytes);
  // split at odd sizes so lines straddle chunk boundaries
  for (let i = 0; i < body.length; i += chunk) p.push(Buffer.from(body.slice(i, i + chunk)));
  return p.result();
}

test('OpenAI JSON usage', () => {
  assert.deepEqual(parse('application/json', readFixture('llm', 'openai.json')), { in: 10, out: 20, est: false });
});

test('OpenAI SSE with final usage chunk', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'openai.sse')), { in: 12, out: 2, est: false });
});

test('Anthropic events: input from message_start, output from message_delta', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'anthropic.sse')), { in: 25, out: 40, est: false });
});

test('Ollama stream final counts', () => {
  assert.deepEqual(parse('application/x-ndjson', readFixture('llm', 'ollama.ndjson')), { in: 30, out: 7, est: false });
});

test('no usage: estimated from request bytes and content chunks, malformed lines ignored', () => {
  assert.deepEqual(parse('text/event-stream', readFixture('llm', 'nousage.sse'), 400), { in: 100, out: 3, est: true });
});

test('nothing countable yields null', () => {
  assert.equal(parse('text/plain', 'hello\nworld\n'), null);
});
