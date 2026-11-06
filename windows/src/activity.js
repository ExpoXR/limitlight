// "Is this AI being used right now?" Local-file activity for Claude/Codex (fast, no network).
// Other providers fall back to usage-percent increases tracked in main.js.
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = os.homedir();
const RECENT_MS = 15000;

function newestJsonl(dir, depth, out) {
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0) newestJsonl(p, depth - 1, out);
    } else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}

function makeWatcher(root, depth) {
  let files = [];
  let scanned = 0;
  return () => {
    const now = Date.now();
    if (now - scanned > 30000) {
      scanned = now;
      const all = [];
      newestJsonl(root, depth, all);
      files = all
        .map((f) => {
          try {
            return [f, fs.statSync(f).mtimeMs];
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map((x) => x[0]);
    }
    let newest = 0;
    for (const f of files) {
      try {
        newest = Math.max(newest, fs.statSync(f).mtimeMs);
      } catch {}
    }
    return newest;
  };
}

const watchers = {
  claude: makeWatcher(path.join(home, '.claude', 'projects'), 2),
  codex: makeWatcher(path.join(home, '.codex', 'sessions'), 3),
};

// ms timestamp of last local activity, or 0
function lastLocalActivity(id) {
  const w = watchers[id];
  return w ? w() : 0;
}

module.exports = { lastLocalActivity, RECENT_MS };
