require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const backoff = require('../src/backoff');

test('backoff doubles from 60s and caps at 300s', () => {
  const waits = [1, 2, 3, 4, 5].map(() => backoff.fail('seq', undefined, 0));
  assert.deepEqual(waits, [60000, 120000, 240000, 300000, 300000]);
  backoff.ok('seq');
});

test('a longer Retry-After wins, capped at one hour', () => {
  assert.equal(backoff.fail('ra', 15 * 60000, 0), 15 * 60000);
  assert.equal(backoff.fail('ra2', 5 * 3600000, 0), 3600000);
  assert.equal(backoff.fail('ra3', -5, 0), 60000); // invalid hint ignored
});

test('remaining counts down and ok() clears', () => {
  backoff.fail('rem', undefined, 1000);
  assert.equal(backoff.remaining('rem', 31000), 30000);
  assert.equal(backoff.remaining('rem', 999999), 0);
  backoff.ok('rem');
  assert.equal(backoff.remaining('rem', 1000), 0);
});
