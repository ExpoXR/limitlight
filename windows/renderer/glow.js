// Which limit warnings glow (plan.md §11.3). Each window at or above a level is one "key"
// (provider:window:level). A key glows until the user acknowledges it (hover, open, or a timer,
// chosen in Settings > Appearance); it re-arms when it goes away (usage dropped, window reset) or
// rises (nearing limit -> critical, or another provider gets there). Text markers never hide.
// Plain script: loaded by index.html, and require()-able by the Node tests.
(function () {
  function keys(list, warnPct, critPct) {
    const out = new Map();
    for (const p of list || []) {
      if (p.status !== 'current' && p.status !== 'stale') continue;
      for (const w of p.windows || []) {
        if (typeof w.pct !== 'number') continue;
        const lvl = w.pct >= critPct ? 'crit' : w.pct >= warnPct ? 'warn' : null;
        if (lvl) out.set(`${p.id}:${w.label}:${lvl}`, lvl);
      }
    }
    return out;
  }
  // highest level among keys not yet acknowledged
  function level(active, acked) {
    let lvl = null;
    for (const [k, l] of active) {
      if (acked.has(k)) continue;
      if (l === 'crit') return 'crit';
      lvl = 'warn';
    }
    return lvl;
  }
  // forget acknowledgements for keys that are gone, so they glow again when they come back
  const prune = (acked, active) => new Set([...acked].filter((k) => active.has(k)));

  const api = { keys, level, prune };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.LimitGlow = api;
})();
