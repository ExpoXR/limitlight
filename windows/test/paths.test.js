require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tmpDir } = require('./helpers');
const { findCli, findHome, runCli } = require('../src/paths');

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

test('findCli: the CLI inside an editor extension; Antigravity CLI in its own folder', async () => {
  const home = tmpDir();
  const claude = touch(home, '.cursor', 'extensions', 'anthropic.claude-code-2.1.355-win32-x64', 'resources', 'native-binary', 'claude.exe');
  const codex = touch(home, '.vscode', 'extensions', 'openai.chatgpt-26.1218.42203-win32-x64', 'bin', 'windows-x86_64', 'codex.exe');
  const agy = touch(home, 'local', 'agy', 'bin', 'agy.exe');
  const env = { USERPROFILE: home, LOCALAPPDATA: path.join(home, 'local') };
  assert.equal(await findCli('claude', { fresh: true, env }), claude);
  assert.equal(await findCli('codex', { fresh: true, env }), codex);
  assert.equal(await findCli('agy', { fresh: true, env }), agy);
});

test('runCli: exit code, output, closed stdin; a missing program is not an exception', async () => {
  const js = (code) => runCli(process.execPath, ['-e', code]);
  assert.deepEqual(await js('process.stdin.resume(); process.stdin.on("end", () => console.log("hi"))'), { ok: true, out: 'hi\n' });
  assert.equal((await js('process.exit(1)')).ok, false);
  assert.deepEqual(await runCli(path.join(tmpDir(), 'none.exe'), []), { ok: false, out: '' });
});

// npm installs CLIs as .cmd shims, often under "C:\\Users\\First Last": only testable on Windows (CI)
test('runCli: a .cmd shim in a folder with spaces', { skip: process.platform !== 'win32' }, async () => {
  const cmd = path.join(tmpDir('limit light '), 'claude.cmd');
  fs.writeFileSync(cmd, '@echo %1-%2\r\n');
  assert.equal((await runCli(cmd, ['auth', 'status'])).out.trim(), 'auth-status');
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
