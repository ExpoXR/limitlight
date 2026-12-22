require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPoller } = require('../src/poller');

// Manual timer: records the delay of the single pending timer; fire() runs it.
function fakeTimers() {
  const t = { pending: null, delays: [] };
  t.setTimer = (fn, ms) => {
    t.pending = fn;
    t.delays.push(ms);
    return fn;
  };
  t.clearTimer = (h) => {
    if (h && h === t.pending) t.pending = null;
  };
  t.fire = () => {
    const fn = t.pending;
    t.pending = null;
    return fn && fn();
  };
  return t;
}

// fetch that stays pending until release() is called; counts calls and keeps signals.
function gatedFetch() {
  const f = { calls: 0, signals: [], gates: [] };
  f.fn = (signal) => {
    f.calls++;
    f.signals.push(signal);
    return new Promise((resolve, reject) => {
      f.gates.push(resolve);
      signal.addEventListener('abort', () => {
        f.gates.splice(f.gates.indexOf(resolve), 1);
        reject(new Error('aborted'));
      });
    });
  };
  f.release = (v) => f.gates.shift()(v);
  return f;
}

const tick = () => new Promise((r) => setImmediate(r));

function make(over = {}) {
  const timers = fakeTimers();
  const f = gatedFetch();
  const committed = [];
  const busy = [];
  const p = createPoller({
    fetch: f.fn,
    commit: (v) => committed.push(v),
    interval: () => 60000,
    random: () => 0.5, // no jitter
    onBusy: (b) => busy.push(b),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    ...over,
  });
  return { p, f, timers, committed, busy };
}

test('five refreshes during a request: one active call plus one queued call', async () => {
  const { p, f, committed } = make();
  const all = [1, 2, 3, 4, 5].map(() => p.refresh());
  assert.equal(f.calls, 1);
  f.release('a');
  await tick();
  assert.equal(f.calls, 2); // the four extra clicks collapsed into one follow-up
  f.release('b');
  await Promise.all(all);
  assert.deepEqual(committed, ['a', 'b']);
});

test('an aborted (superseded) request never commits', async () => {
  const { p, f, committed } = make();
  p.refresh();
  p.abort();
  assert.equal(f.signals[0].aborted, true);
  const second = p.refresh();
  f.release('new');
  await second;
  assert.deepEqual(committed, ['new']);
  assert.equal(f.calls, 2);
});

test('next poll waits for the backoff exactly, otherwise the interval', async () => {
  let backoff = 0;
  const { p, f, timers } = make({ wait: () => backoff });
  p.refresh();
  f.release(1);
  await tick();
  assert.equal(timers.delays.at(-1), 60000);
  backoff = 300000;
  timers.fire();
  f.release(2);
  await tick();
  assert.equal(timers.delays.at(-1), 300000);
});

test('jitter stays within +-10% of the interval', async () => {
  for (const r of [0, 1]) {
    const { p, f, timers } = make({ random: () => r });
    p.refresh();
    f.release(1);
    await tick();
    assert.equal(Math.round(timers.delays.at(-1)), r ? 66000 : 54000);
  }
});

test('changing the interval reschedules the pending timer', async () => {
  let every = 60000;
  const { p, f, timers } = make({ interval: () => every });
  p.refresh();
  f.release(1);
  await tick();
  every = 5000;
  p.reschedule();
  assert.equal(timers.delays.at(-1), 5000);
  assert.ok(timers.pending);
});

test('a refresh while the timer is pending runs now and leaves one timer (resume case)', async () => {
  const { p, f, timers } = make();
  p.start();
  timers.fire();
  f.release(1);
  await tick();
  const before = timers.delays.length;
  const r = p.refresh();
  p.refresh();
  assert.equal(timers.pending, null); // the pending timer was cancelled, not run in addition
  f.release(2);
  await tick();
  f.release(3);
  await r;
  await tick();
  assert.equal(f.calls, 3);
  assert.equal(timers.delays.length, before + 1);
});

test('stop aborts the request and schedules nothing more', async () => {
  const { p, f, timers, committed, busy } = make();
  const r = p.refresh();
  p.stop();
  await r;
  await tick();
  assert.equal(f.signals[0].aborted, true);
  assert.equal(timers.pending, null);
  assert.deepEqual(committed, []);
  assert.deepEqual(busy, [true, false, false]);
  await p.refresh();
  assert.equal(f.calls, 1);
});

test('errors are reported, not thrown, and polling continues', async () => {
  const errors = [];
  const { p, timers } = make({ fetch: async () => { throw new Error('boom'); }, onError: (e) => errors.push(e.message) });
  await p.refresh();
  await tick();
  assert.deepEqual(errors, ['boom']);
  assert.ok(timers.pending);
});
