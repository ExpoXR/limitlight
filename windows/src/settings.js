const fs = require('fs');
const path = require('path');
const { userData } = require('./paths');

const defaults = {
  displayId: null,
  autostart: true,
  firstRunDone: false,
  glass: { color: '#1c1c20', alpha: 0.55 },
  refreshSec: 30,
  orbit: true, // animated light around the pill while an AI is in use
  providers: {}, // id -> { color, enabled }
  llms: [], // [{ id, name, baseUrl, port, color, enabled }]
};
let cache = null;

function file() {
  return path.join(userData(), 'settings.json');
}

const clamp = (n, lo, hi, d) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c) ? c : d);

function sanitize(s) {
  const g = s.glass || {};
  const providers = {};
  for (const [id, v] of Object.entries(s.providers || {})) {
    providers[id] = { color: v && /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : undefined, enabled: !v || v.enabled !== false };
  }
  const llms = (Array.isArray(s.llms) ? s.llms : [])
    .filter((l) => l && typeof l.id === 'string' && /^https?:\/\//i.test(l.baseUrl || '') && Number.isInteger(l.port))
    .map((l) => ({
      id: l.id,
      name: String(l.name || 'LLM').slice(0, 40),
      baseUrl: String(l.baseUrl).trim().replace(/\/+$/, ''),
      port: l.port,
      color: hex(l.color, '#fbbf24'),
      enabled: l.enabled !== false,
    }));
  return {
    ...s,
    llms,
    glass: { color: hex(g.color, defaults.glass.color), alpha: clamp(Number(g.alpha), 0, 1, defaults.glass.alpha) },
    refreshSec: Math.round(clamp(Number(s.refreshSec), 1, 86400, defaults.refreshSec)),
    orbit: s.orbit !== false,
    providers,
  };
}

function load() {
  if (cache) return cache;
  try {
    cache = sanitize({ ...defaults, ...JSON.parse(fs.readFileSync(file(), 'utf8')) });
  } catch {
    cache = sanitize({ ...defaults });
  }
  return cache;
}

function save(patch) {
  cache = sanitize({ ...load(), ...patch });
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify(cache, null, 2));
  } catch (e) {
    console.error('settings save failed', e.message);
  }
  return cache;
}

module.exports = { load, save, defaults, sanitize };
