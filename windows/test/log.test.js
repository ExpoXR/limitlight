const { tmpDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('redaction removes tokens, keys, cookies, JWTs and the home folder', () => {
  const { redact } = require('../src/log');
  const home = os.homedir();
  const line = [
    'Authorization: Bearer abcdefghijklmnop12345',
    'token gho_ABCDEFGHIJKLMNOPQRST',
    'key sk-or-v1-0123456789abcdef',
    'anthropic sk-ant-api03-ZYXWVUTSRQ',
    'pat ghp_0123456789abcdefghij',
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJlMTIz',
    'Cookie: WorkosCursorSessionToken=user%3A%3Asecret',
    `path ${path.join(home, '.claude', '.credentials.json')}`,
    `json ${JSON.stringify(path.join(home, 'x')).slice(1, -1)}`,
  ].join('\n');
  const out = redact(line);
  for (const secret of ['abcdefghijklmnop12345', 'gho_ABCDEFGHIJKLMNOPQRST', 'sk-or-v1-0123456789abcdef', 'sk-ant-api03-ZYXWVUTSRQ', 'ghp_0123456789abcdefghij', 'eyJhbGciOiJIUzI1NiJ9', 'secret', home]) {
    assert.equal(out.includes(secret), false, `leaked: ${secret}\n${out}`);
  }
  assert.match(out, /~[\\/]\.claude/);
  assert.equal(redact('[poll] failed claude Offline'), '[poll] failed claude Offline'); // ordinary text untouched
});

test('rotation keeps limitlight.log plus .1-.3, each bounded, and drops the 1.4.0 .old file', (t) => {
  const dir = tmpDir();
  const prev = process.env.LIMITLIGHT_USER_DATA;
  process.env.LIMITLIGHT_USER_DATA = dir;
  delete require.cache[require.resolve('../src/log')];
  const { log, logPath, MAX_BYTES } = require('../src/log');
  t.after(() => {
    process.env.LIMITLIGHT_USER_DATA = prev;
    delete require.cache[require.resolve('../src/log')];
  });
  const real = process.stdout.write;
  process.stdout.write = () => true; // keep test output readable
  try {
    fs.writeFileSync(logPath() + '.old', 'legacy');
    fs.writeFileSync(path.join(dir, 'limitlight.3.log'), 'oldest'); // existing rotated files must not block rotation
    const big = 'x'.repeat(64 * 1024);
    for (let i = 0; i < 80; i++) log.info(big);
  } finally {
    process.stdout.write = real;
  }
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('limitlight')).sort();
  assert.deepEqual(files, ['limitlight.1.log', 'limitlight.2.log', 'limitlight.3.log', 'limitlight.log']);
  for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size <= MAX_BYTES + 70 * 1024, f);
});

test('clear() empties the log and removes the rotated copies', () => {
  const dir = tmpDir();
  const prev = process.env.LIMITLIGHT_USER_DATA;
  process.env.LIMITLIGHT_USER_DATA = dir;
  delete require.cache[require.resolve('../src/log')];
  try {
    const { logPath, clear } = require('../src/log');
    fs.writeFileSync(logPath(), 'secret-free but old');
    for (const n of [1, 2, 3]) fs.writeFileSync(path.join(dir, `limitlight.${n}.log`), 'x');
    clear();
    assert.deepEqual(fs.readdirSync(dir), ['limitlight.log']);
    assert.equal(fs.readFileSync(logPath(), 'utf8'), '');
  } finally {
    process.env.LIMITLIGHT_USER_DATA = prev;
    delete require.cache[require.resolve('../src/log')];
  }
});
