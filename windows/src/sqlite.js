// Read another app's SQLite database (Hermes Agent, the Ollama app) without ever writing to it.
// node:sqlite ships with Electron and, unlike sql.js, also reads the write-ahead log (WAL), so rows
// the app has not checkpointed yet still count.
const fs = require('fs');
const os = require('os');
const path = require('path');

// -> { db, done }. A WSL share or a locked file may refuse SQLite's read locks: then a private copy
// of the database and its WAL is read and deleted again.
function openReadOnly(file) {
  const { DatabaseSync } = require('node:sqlite');
  try {
    return { db: new DatabaseSync(file, { readOnly: true }), done: () => {} };
  } catch {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'limitlight-db-'));
    const copy = path.join(dir, path.basename(file));
    try {
      fs.copyFileSync(file, copy);
      if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', copy + '-wal');
      return { db: new DatabaseSync(copy), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }
}

// Newest WAL write of any of these databases (ms, 0 if none): "is the app working right now?"
function walActivity(files) {
  let newest = 0;
  for (const f of files) {
    try {
      newest = Math.max(newest, fs.statSync(f + '-wal').mtimeMs);
    } catch {}
  }
  return newest;
}

module.exports = { openReadOnly, walActivity };
