const path = require('path');
const { userData } = require('./paths');
const storage = require('./storage');

const defaults = {
  schemaVersion: 1,
  displayId: null,
  autostart: true,
  firstRunDone: false,
  glass: { color: '#1c1c20', alpha: 0.55, rim: '#ffffff' }, // rim: border highlight + top reflection
  refreshSec: 30,
  orbit: true, // animated light around the pill while an AI is in use
  radius: 20, // island corner radius in px (collapsed); expanded uses 1.5x. 0 = square
  llmIdleSec: 300, // LLM proxy: give up when the server sends nothing for this long
  theme: 'dark', // Settings window: 'dark' | 'light' (never follows the OS, Design-full.md §3)
  warnPct: 80, // pill: amber from here
  critPct: 95, // pill: red from here
  glowAck: { hover: true, open: true, afterSec: 0 }, // when a warning glow stops: on hover, on opening, after N s (0 = never)
  order: [], // pill order: provider / LLM ids; unlisted ones follow in default order
  maxVisible: 6, // collapsed pill shows at most this many, then "+N"
  onboarding: { step: 0, dismissedAt: null }, // first-run setup progress until firstRunDone
  providers: {}, // id -> { color, enabled }
  llms: [], // [{ id, name, baseUrl, port, color, enabled }]
};
let cache = null;
let recovered = false; // settings came from the backup file (main file missing or corrupt)

function file() {
  return path.join(userData(), 'settings.json');
}

const clamp = (n, lo, hi, d) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c) ? c : d);

// warn < crit, both 1-100; an inconsistent pair falls back to the defaults
function thresholds(s) {
  const warnPct = Math.round(clamp(Number(s.warnPct), 1, 100, defaults.warnPct));
  const critPct = Math.round(clamp(Number(s.critPct), 1, 100, defaults.critPct));
  return warnPct < critPct ? { warnPct, critPct } : { warnPct: defaults.warnPct, critPct: defaults.critPct };
}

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
      requireToken: l.requireToken === true,
    }));
  return {
    ...s,
    llms,
    // alpha floor 0.2: numbers must stay readable on any desktop (Design-full.md §17 E-003)
    glass: { color: hex(g.color, defaults.glass.color), alpha: clamp(Number(g.alpha), 0.2, 1, defaults.glass.alpha), rim: hex(g.rim, defaults.glass.rim) },
    refreshSec: Math.round(clamp(Number(s.refreshSec), 1, 86400, defaults.refreshSec)),
    orbit: s.orbit !== false,
    radius: Math.round(clamp(Number(s.radius), 0, 24, defaults.radius)),
    llmIdleSec: Math.round(clamp(Number(s.llmIdleSec), 30, 3600, defaults.llmIdleSec)),
    theme: s.theme === 'light' ? 'light' : 'dark',
    ...thresholds(s),
    glowAck: {
      hover: !s.glowAck || s.glowAck.hover !== false,
      open: !s.glowAck || s.glowAck.open !== false,
      afterSec: Math.round(clamp(Number(s.glowAck && s.glowAck.afterSec), 0, 86400, 0)),
    },
    order: Array.isArray(s.order) ? [...new Set(s.order.filter((x) => typeof x === 'string'))].slice(0, 100) : [],
    maxVisible: Math.round(clamp(Number(s.maxVisible), 1, 12, defaults.maxVisible)),
    onboarding: {
      step: Math.round(clamp(Number(s.onboarding && s.onboarding.step), 0, 4, 0)),
      dismissedAt: s.onboarding && Number.isFinite(s.onboarding.dismissedAt) ? s.onboarding.dismissedAt : null,
    },
    providers,
  };
}

function load() {
  if (cache) return cache;
  const r = storage.read(file(), {});
  recovered = r.recovered;
  cache = sanitize({ ...defaults, ...(r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? r.value : {}) });
  return cache;
}

function save(patch) {
  cache = sanitize({ ...load(), ...patch });
  try {
    storage.write(file(), cache);
  } catch (e) {
    require('./log').log.error('[settings] save failed', e.code || e.message);
  }
  return cache;
}

module.exports = { load, save, defaults, sanitize, wasRecovered: () => recovered };
