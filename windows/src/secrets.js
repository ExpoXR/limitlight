// Encrypted-at-rest secret store (Windows DPAPI via Electron safeStorage).
const fs = require('fs');
const path = require('path');
const { userData } = require('./paths');
const safeStorage = () => require('electron').safeStorage;

let cache = null;
const file = () => path.join(userData(), 'secrets.json');

function read() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    cache = {};
  }
  return cache;
}

function write() {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(cache));
}

function get(id) {
  const v = read()[id];
  if (!v) return null;
  try {
    return safeStorage().decryptString(Buffer.from(v, 'base64'));
  } catch {
    return null;
  }
}

function set(id, value) {
  if (!safeStorage().isEncryptionAvailable()) throw new Error('Secure storage unavailable');
  read()[id] = safeStorage().encryptString(String(value).trim()).toString('base64');
  write();
}

function del(id) {
  delete read()[id];
  write();
}

module.exports = { get, set, del, has: (id) => !!read()[id] };
