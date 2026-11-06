// Bounded, redacted log file (plan.md §8.4): %APPDATA%\limitlight\limitlight.log + .1 .. .3,
// 512 KB each (2 MB in total). Levels debug < info < warn < error; packaged builds write info and up
// unless LIMITLIGHT_DEBUG=1. Every line is redacted before it is written: tokens, keys, cookies,
// JWTs and the user's home folder never reach the disk.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { userData } = require('./paths');

const MAX_BYTES = 512 * 1024;
const KEEP = 3;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

let file = null;
const logPath = () => file || (file = path.join(userData(), 'limitlight.log'));
const packaged = () => !process.env.LIMITLIGHT_USER_DATA && require('electron').app.isPackaged;
const minLevel = () => (process.env.LIMITLIGHT_DEBUG || !packaged() ? LEVELS.debug : LEVELS.info);

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const home = os.homedir();
const homeRes = [home, JSON.stringify(home).slice(1, -1)].filter((h) => h.length > 3).map((h) => new RegExp(esc(h), 'gi'));

function redact(s) {
  s = s
    .replace(/\b(Bearer|token|Basic)(\s+|=)[A-Za-z0-9._~+/=-]{8,}/gi, '$1$2[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, '[redacted-jwt]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted-key]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}/g, '[redacted-key]')
    .replace(/\b(cookie|set-cookie|authorization)("?\s*[:=]\s*"?)[^"\n]+/gi, '$1$2[redacted]');
  for (const re of homeRes) s = s.replace(re, '~');
  return s;
}

function rotate(p) {
  try {
    if (fs.statSync(p).size <= MAX_BYTES) return;
  } catch {
    return;
  }
  for (let i = KEEP; i >= 1; i--) {
    const from = i === 1 ? p : `${p.replace(/\.log$/, '')}.${i - 1}.log`;
    const to = `${p.replace(/\.log$/, '')}.${i}.log`;
    try {
      if (i === KEEP) fs.rmSync(to, { force: true });
      fs.renameSync(from, to);
    } catch {}
  }
  fs.rmSync(p + '.old', { force: true }); // 1.4.0 rotation leftover
}

function write(level, args) {
  if (LEVELS[level] < minLevel()) return;
  const text = args.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  const line = redact(`${new Date().toISOString()}${level === 'info' ? '' : ' ' + level.toUpperCase()} ${text}`) + '\n';
  try {
    const p = logPath();
    rotate(p);
    fs.appendFileSync(p, line);
  } catch {}
  if (!packaged()) process.stdout.write(line);
}

const log = (...a) => write('info', a);
for (const level of Object.keys(LEVELS)) log[level] = (...a) => write(level, a);

// Empty the log and drop the rotated copies (Settings > About > Clear log).
function clear() {
  const p = logPath();
  for (let i = 1; i <= KEEP; i++) fs.rmSync(`${p.replace(/\.log$/, '')}.${i}.log`, { force: true });
  fs.rmSync(p + '.old', { force: true });
  fs.writeFileSync(p, '');
}

module.exports = { log, logPath, redact, clear, MAX_BYTES };
