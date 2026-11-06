require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const backoff = require('../src/backoff');

test('backoff doubles from 60s and caps at 600s', () => {
  const waits = [1, 2, 3, 4, 5, 6].map(() => backoff.fail('seq', undefined, 0));
  assert.deepEqual(waits, [60000, 120000, 240000, 480000, 600000, 600000]);
  backoff.reset('seq');
});

test('a longer Retry-After wins, capped at one hour', () => {
  assert.equal(backoff.fail('ra', 15 * 60000, 0), 15 * 60000);
  assert.equal(backoff.fail('ra2', 5 * 3600000, 0), 3600000);
  assert.equal(backoff.fail('ra3', -5, 0), 60000); // invalid hint ignored
});

test('remaining counts down; ok() lets the next poll go ahead', () => {
  backoff.fail('rem', undefined, 1000);
  assert.equal(backoff.remaining('rem', 31000), 30000);
  assert.equal(backoff.remaining('rem', 999999), 0);
  backoff.ok('rem', 61000);
  assert.equal(backoff.remaining('rem', 61000), 0);
});

// The real Claude pattern: ok, 429, ok, 429 ... every 60 s.
test('after recovering from a 429, polls stay at twice the working wait for 30 minutes', () => {
  backoff.fail('calm', undefined, 0); // 60 s wait
  backoff.ok('calm', 60000);
  assert.equal(backoff.floor('calm', 61000), 120000);
  assert.equal(backoff.floor('calm', 60000 + backoff.CALM_MS + 1), 0); // calm period over
});

test('a 429 during the calm period escalates instead of starting over', () => {
  backoff.fail('esc', undefined, 0);
  backoff.ok('esc', 60000);
  assert.equal(backoff.fail('esc', undefined, 200000), 120000);
  backoff.ok('esc', 320000);
  assert.equal(backoff.floor('esc', 330000), 240000);
});

test('a clean calm period forgets the strikes; reset() forgets at once', () => {
  backoff.fail('clean', undefined, 0);
  backoff.ok('clean', 60000);
  backoff.ok('clean', 60000 + backoff.CALM_MS); // first success after the calm period
  assert.equal(backoff.fail('clean', undefined, 9e9), 60000);
  backoff.reset('clean');
  assert.equal(backoff.remaining('clean', 9e9), 0);
  assert.equal(backoff.floor('clean', 9e9), 0);
  backoff.ok('never-failed'); // no-op
  assert.equal(backoff.floor('never-failed'), 0);
});

test('snapshot/restore carries an active backoff or calm period across a restart, drops expired ones', () => {
  backoff.fail('keep', undefined, 1000); // until 61 000
  backoff.fail('old', undefined, 0);
  const snap = JSON.parse(JSON.stringify(backoff.snapshot()));
  backoff.reset('keep');
  backoff.reset('old');
  backoff.restore(snap, 30000);
  assert.equal(backoff.remaining('keep', 30000), 31000);
  backoff.reset('keep');
  backoff.restore(snap, 9e9); // long after: nothing comes back
  assert.equal(backoff.remaining('keep', 9e9), 0);
  backoff.restore({ junk: 'x', bad: { strikes: 'no' } }, 0); // ignored
  assert.equal(backoff.floor('junk', 0), 0);
});
