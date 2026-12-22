// One polling controller per provider (plan.md §6). Pure scheduling: what to fetch and how to
// apply it are passed in, as are timers and randomness, so tests drive it without real time.
//
// - At most one request in flight. Refreshes asked for meanwhile collapse into one follow-up run.
// - Recursive setTimeout: the next poll is scheduled after the current one finishes, so a slow
//   request or a sleeping PC never produces a burst of catch-up calls.
// - Next delay = max(interval with +-jitter, wait()), where wait() is the provider's backoff, so a
//   rate-limited provider is next asked exactly when its backoff ends.
// - abort() cancels the in-flight request and bumps the generation, so its result is dropped.
function createPoller({
  fetch, // (signal) => Promise<result>
  commit, // (result) => void, only called for the current generation
  interval, // () => ms between polls
  wait = () => 0, // () => ms that must still pass before the next poll (backoff)
  onBusy = () => {}, // (busy: boolean)
  onError = () => {},
  jitter = 0.1,
  random = Math.random,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer = null;
  let controller = null;
  let generation = 0;
  let stopped = false;
  let waiters = []; // resolvers for refreshes that the next run must satisfy
  let nextAt = null; // when the pending timer fires (for the Refresh tab)

  const busy = () => controller !== null;

  function schedule(delay, now = Date.now()) {
    clearTimer(timer);
    timer = stopped ? null : setTimer(run, Math.max(0, delay));
    nextAt = timer ? now + Math.max(0, delay) : null;
  }

  function nextDelay() {
    const base = interval();
    return Math.max(base * (1 + (random() * 2 - 1) * jitter), wait());
  }

  async function run() {
    if (stopped || busy()) return;
    clearTimer(timer);
    timer = null;
    nextAt = null;
    const mine = ++generation;
    const done = waiters;
    waiters = [];
    controller = new AbortController();
    onBusy(true);
    try {
      const result = await fetch(controller.signal);
      if (mine === generation && !stopped) commit(result);
    } catch (e) {
      if (mine === generation) onError(e);
    } finally {
      if (mine === generation) controller = null;
      onBusy(busy());
      done.forEach((resolve) => resolve());
    }
    if (stopped || busy()) return;
    if (waiters.length) run();
    else schedule(nextDelay());
  }

  // Drop the in-flight request (account changed, unlinked); its result will be ignored.
  function abort() {
    if (!controller) return;
    generation++;
    controller.abort();
    controller = null;
    onBusy(false);
    if (waiters.length && !stopped) run(); // refreshes queued behind the dropped request still run
  }

  return {
    start: (delay = 0) => schedule(delay),
    // Run now, or once more right after the request in flight. Resolves when that run finished.
    refresh() {
      if (stopped) return Promise.resolve();
      const p = new Promise((resolve) => waiters.push(resolve));
      if (!busy()) run();
      return p;
    },
    // Interval changed: keep the in-flight request, re-plan the pending timer.
    reschedule() {
      if (!busy() && !stopped) schedule(nextDelay());
    },
    abort,
    stop() {
      stopped = true;
      clearTimer(timer);
      timer = null;
      abort();
      waiters.splice(0).forEach((resolve) => resolve());
    },
    busy,
    nextAt: () => nextAt,
  };
}

module.exports = { createPoller };
