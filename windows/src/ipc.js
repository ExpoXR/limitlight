// IPC hardening (plan.md §12.2): every handler accepts calls only from the window it belongs to, and
// every payload is checked against a small hand-written shape. Unknown keys are refused, numbers are
// bounded, strings are length-capped. Pure: the Electron parts are passed in.

const isPlain = (x) => !!x && typeof x === 'object' && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;

const v = {
  str: (max) => (x) => typeof x === 'string' && x.length <= max,
  bool: (x) => typeof x === 'boolean',
  num: (min, max) => (x) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max,
  hex: (x) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x),
  oneOf: (...values) => (x) => values.includes(x),
  arrayOf: (item, max) => (x) => Array.isArray(x) && x.length <= max && x.every(item),
  // { key: value } with string keys up to keyMax characters, at most max entries
  mapOf: (value, max, keyMax = 100) => (x) => isPlain(x) && Object.keys(x).length <= max && Object.entries(x).every(([k, val]) => k.length > 0 && k.length <= keyMax && value(val)),
  // every key must be known and valid; missing keys are fine (patches)
  shape: (spec) => (x) => isPlain(x) && Object.keys(x).every((k) => Object.prototype.hasOwnProperty.call(spec, k) && spec[k](x[k])),
};

function check(valid, value, what = 'request') {
  if (!valid(value)) throw new Error(`LimitLight refused an invalid ${what}`);
  return value;
}

// (getWindow) -> (event) => throws unless the call comes from that window's own top frame
const onlyFrom = (getWindow) => (e) => {
  const w = getWindow();
  if (!w || w.isDestroyed() || e.sender !== w.webContents || (e.senderFrame && e.senderFrame !== w.webContents.mainFrame)) {
    throw new Error('LimitLight refused a call from an unexpected window');
  }
};

// External links: exact matches only (no prefixes, so expoxr.com.evil.example or user@host tricks fail).
const EXTERNAL = new Set(['https://expoxr.com']);
const allowedExternal = (url) => typeof url === 'string' && EXTERNAL.has(url);

// Payload shapes for the Settings window's write calls.
const SETTINGS_PATCH = v.shape({
  glass: v.shape({ color: v.hex, alpha: v.num(0, 1), rim: v.hex }),
  refreshSec: v.num(1, 86400),
  orbit: v.bool,
  idleCircle: v.bool,
  autoHide: v.bool,
  radius: v.num(0, 24),
  llmIdleSec: v.num(30, 3600),
  theme: v.oneOf('dark', 'light'),
  warnPct: v.num(1, 100),
  critPct: v.num(1, 100),
  glowAck: v.shape({ hover: v.bool, open: v.bool, afterSec: v.num(0, 86400) }),
  maxVisible: v.num(1, 12),
  order: v.arrayOf(v.str(250), 200), // ids, incl. tracked models "llm:<uuid>#<model>"
  onboardingStep: v.num(0, 4),
});
// Models tracked as their own pill entries: { "qwen3:4b": { color: "#34d399" } }
const MODELS = v.mapOf(v.shape({ color: v.hex }), 50);
const PROVIDER_PATCH = v.shape({ color: v.hex, enabled: v.bool, models: MODELS, group: v.bool });
const LLM_NEW = v.shape({ name: v.str(100), baseUrl: v.str(2048), color: v.hex, models: MODELS });
const LLM_PATCH = v.shape({ name: v.str(100), baseUrl: v.str(2048), color: v.hex, enabled: v.bool, models: MODELS, group: v.bool });

module.exports = { v, check, onlyFrom, allowedExternal, isPlain, SETTINGS_PATCH, PROVIDER_PATCH, LLM_NEW, LLM_PATCH };
