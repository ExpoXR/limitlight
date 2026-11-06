// Shared test setup: fixed UTC clock, a throwaway userData folder, fixture paths.
process.env.TZ = 'UTC';
const fs = require('fs');
const os = require('os');
const path = require('path');

const FIXTURES = path.join(__dirname, '..', '..', 'fixtures');
const NOW = Date.parse('2026-11-06T12:00:00Z');

function tmpDir(prefix = 'limitlight-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// Every store resolves its folder through src/paths.js; never touch the real %APPDATA%.
process.env.LIMITLIGHT_USER_DATA = tmpDir('limitlight-userdata-');

const fixture = (...p) => path.join(FIXTURES, ...p);
const readFixture = (...p) => fs.readFileSync(fixture(...p), 'utf8');

module.exports = { FIXTURES, NOW, tmpDir, fixture, readFixture };
