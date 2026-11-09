require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loginScript } = require('../src/accounts');

test('sign-in script: CRLF batch that sets the fresh PATH and runs the official login command', () => {
  const s = loginScript({ name: 'Claude', loginCmd: 'claude auth login' }, 'C:\\a;"C:\\b"');
  const lines = s.split('\r\n');
  assert.equal(lines[0], '@echo off');
  assert.equal(lines[1], 'chcp 65001 >nul');
  assert.ok(lines.includes('set "PATH=C:\\a;C:\\b"')); // quotes stripped: they would end the set
  assert.ok(lines.includes('claude auth login'));
  assert.ok(!/[^\r]\n/.test(s));
});
