const { tmpDir } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const storage = require('../src/storage');

test('write then read round-trips; missing file gives the fallback', () => {
  const f = path.join(tmpDir(), 'sub', 'a.json');
  assert.deepEqual(storage.read(f, { d: 1 }), { value: { d: 1 }, recovered: false });
  storage.write(f, { x: 1 });
  assert.deepEqual(storage.read(f, null), { value: { x: 1 }, recovered: false });
  assert.equal(fs.existsSync(f + '.tmp'), false);
});

test('each write keeps the previous version as .bak', () => {
  const f = path.join(tmpDir(), 'a.json');
  storage.write(f, { v: 1 });
  storage.write(f, { v: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(f + '.bak', 'utf8')), { v: 1 });
});

test('corrupt main file: the backup is used and reported', () => {
  const f = path.join(tmpDir(), 'a.json');
  storage.write(f, { v: 1 });
  storage.write(f, { v: 2 });
  fs.writeFileSync(f, '{"v": 2, trunc');
  assert.deepEqual(storage.read(f, null), { value: { v: 1 }, recovered: true });
});

test('crash between the two renames (main missing, tmp left over): old content is readable', () => {
  const f = path.join(tmpDir(), 'a.json');
  storage.write(f, { v: 1 });
  // simulate: new content written to .tmp, main renamed to .bak, process dies before tmp -> main
  fs.writeFileSync(f + '.tmp', JSON.stringify({ v: 2 }));
  fs.renameSync(f, f + '.bak');
  assert.deepEqual(storage.read(f, null), { value: { v: 1 }, recovered: true });
  storage.write(f, { v: 3 }); // next save repairs it
  assert.deepEqual(storage.read(f, null), { value: { v: 3 }, recovered: false });
});

test('crash while writing .tmp leaves the main file untouched', () => {
  const f = path.join(tmpDir(), 'a.json');
  storage.write(f, { v: 1 });
  fs.writeFileSync(f + '.tmp', '{"v": 2, half');
  assert.deepEqual(storage.read(f, null), { value: { v: 1 }, recovered: false });
});

test('both files broken: fallback, not a crash', () => {
  const f = path.join(tmpDir(), 'a.json');
  fs.writeFileSync(f, 'x');
  fs.writeFileSync(f + '.bak', 'y');
  assert.deepEqual(storage.read(f, 'fb'), { value: 'fb', recovered: false });
});

test('settings: one bad provider or LLM row does not drop the valid ones', () => {
  const { sanitize, defaults } = require('../src/settings');
  const s = sanitize({ ...defaults, providers: { claude: 'junk', codex: { color: '#112233' } }, llms: [{ id: 'llm:ok', baseUrl: 'http://x', port: 1 }, 7, { id: 3 }] });
  assert.equal(s.providers.codex.color, '#112233');
  assert.equal(s.providers.claude.enabled, true);
  assert.equal(s.llms.length, 1);
});
