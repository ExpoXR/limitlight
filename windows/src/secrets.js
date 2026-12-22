// Encrypted-at-rest secret store (Windows DPAPI via Electron safeStorage).
const path = require('path');
const { userData } = require('./paths');
const storage = require('./storage');
const safeStorage = () => require('electron').safeStorage;

let cache = null;
const file = () => path.join(userData(), 'secrets.json');

function read() {
  if (cache) return cache;
  const v = storage.read(file(), {}).value;
  cache = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return cache;
}

const write = () => storage.write(file(), cache);

function get(id) {
  const v = read()[id];
  if (!v) return null;
  try {
    return safeStorage().decryptString(Buffer.from(v, 'base64'));
  } catch {
    return null;
  }
}

// Stored but cannot be decrypted (other Windows user, reinstalled profile, damaged file).
const unreadable = (id) => !!read()[id] && get(id) === null;

function set(id, value) {
  if (!safeStorage().isEncryptionAvailable()) throw new Error('Secure storage unavailable');
  read()[id] = safeStorage().encryptString(String(value).trim()).toString('base64');
  write();
}

function del(id) {
  delete read()[id];
  write();
}

module.exports = { get, set, del, has: (id) => !!read()[id], unreadable };
