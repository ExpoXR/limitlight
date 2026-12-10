require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./helpers');
const { findCli, findHome } = require('../src/paths');

const touch = (...p) => {
  const f = path.join(...p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '');
  return f;
};

// `where` is skipped off Windows, so these exercise the known-folder and Desktop fallbacks through
// the injected env. fresh: true bypasses the 30 s per-CLI cache between cases.
test('findCli: Claude native installer folder (~/.local/bin)', async () => {
  const home = tmpDir();
  const exe = touch(home, '.local', 'bin', 'claude.exe');
  assert.equal(await findCli('claude', { fresh: true, env: { USERPROFILE: home } }), exe);
});

test('findCli: npm global .cmd shim (%APPDATA%\\npm)', async () => {
  const appdata = tmpDir();
  const cmd = touch(appdata, 'npm', 'codex.cmd');
  assert.equal(await findCli('codex', { fresh: true, env: { USERPROFILE: tmpDir(), APPDATA: appdata } }), cmd);
});

test('findCli: Claude Desktop bundled copy, newest version wins', async () => {
  const appdata = tmpDir();
  const old = touch(appdata, 'Claude', 'claude-code', '2.1.100', 'claude.exe');
  const cur = touch(appdata, 'Claude', 'claude-code', '2.1.335', 'claude.exe');
  // make the newer version's folder genuinely newer regardless of creation order
  const past = Date.now() / 1000 - 1000;
  fs.utimesSync(old, past, past);
  assert.equal(await findCli('claude', { fresh: true, env: { USERPROFILE: tmpDir(), APPDATA: appdata } }), cur);
});

test('findCli: a stand-alone CLI is preferred over the Desktop copy', async () => {
  const home = tmpDir();
  const appdata = tmpDir();
  const exe = touch(home, '.local', 'bin', 'claude.exe');
  touch(appdata, 'Claude', 'claude-code', '2.1.335', 'claude.exe');
  assert.equal(await findCli('claude', { fresh: true, env: { USERPROFILE: home, APPDATA: appdata } }), exe);
});

test('findCli: nothing found -> null; no cli -> null', async () => {
  assert.equal(await findCli('codex', { fresh: true, env: { USERPROFILE: tmpDir() } }), null);
  assert.equal(await findCli('', { fresh: true }), null);
});

test('findHome: native folder with a login marker is returned', async () => {
  const nd = tmpDir();
  fs.writeFileSync(path.join(nd, '.credentials.json'), '');
  assert.equal(await findHome('.claude', nd, ['.credentials.json']), nd);
});

test('findHome: Codex session logs alone count as a home (no auth.json)', async () => {
  const cd = tmpDir();
  fs.mkdirSync(path.join(cd, 'sessions'));
  assert.equal(await findHome('.codex', cd, ['auth.json', 'sessions']), cd);
});

test('findHome: no marker anywhere -> null', async () => {
  assert.equal(await findHome('.gemini', tmpDir(), ['oauth_creds.json']), null);
});
