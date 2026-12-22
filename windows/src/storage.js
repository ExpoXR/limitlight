// Crash-safe JSON files (plan.md §8.1).
//
// write: serialize -> <file>.tmp -> fsync -> current file becomes <file>.bak -> tmp renamed over <file>.
// A crash at any point leaves either the old or the new content readable: if <file> is missing or
// corrupt, read() falls back to <file>.bak and reports that it recovered. Contents are never logged.
const fs = require('fs');
const path = require('path');

function parse(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// -> { value, recovered } ; value is `fallback` when neither file is readable
function read(file, fallback) {
  try {
    return { value: parse(file), recovered: false };
  } catch {
    try {
      return { value: parse(file + '.bak'), recovered: true };
    } catch {
      return { value: fallback, recovered: false };
    }
  }
}

function write(file, value, { mode = 0o600 } = {}) {
  const tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(tmp, 'w', mode);
  try {
    fs.writeSync(fd, JSON.stringify(value, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(file, file + '.bak');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  fs.renameSync(tmp, file);
}

module.exports = { read, write };
