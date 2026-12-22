require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loginScript } = require('../src/accounts');

test('sign-in script: CRLF batch that runs the exact CLI with `call` and the fresh PATH', () => {
  const s = loginScript({ name: 'Claude', loginArgs: 'auth login' }, 'C:\\Tools\\claude.cmd', 'C:\\a;"C:\\b";C:\\50%stuff');
  const lines = s.split('\r\n');
  assert.equal(lines[0], '@echo off');
  assert.equal(lines[1], 'chcp 65001 >nul');
  // the CLI's own folder first, quotes stripped (they would end the set), a literal % doubled so cmd
  // does not expand it
  assert.ok(lines.includes('set "PATH=C:\\Tools;C:\\a;C:\\b;C:\\50%%stuff"'));
  // `call` so an npm .cmd shim returns to the script (pause and errors still show); exact path + args
  assert.ok(lines.includes('call "C:\\Tools\\claude.cmd" auth login'));
  assert.ok(lines.includes('pause'));
  assert.ok(!/[^\r]\n/.test(s)); // CRLF only
});

test('sign-in script: empty loginArgs runs the CLI alone (Gemini)', () => {
  const s = loginScript({ name: 'Gemini CLI', loginArgs: '' }, 'C:\\g\\gemini.cmd', 'C:\\a');
  assert.ok(s.split('\r\n').includes('call "C:\\g\\gemini.cmd"'));
});
