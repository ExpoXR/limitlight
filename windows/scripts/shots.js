// Screenshots for review and CI artifacts: every Settings tab (Dark), every first-run setup step,
// and the pill with 12 test entries. Uses throwaway profiles; never touches real data.
//   node scripts/shots.js [outDir]   (default dist/shots)
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const electron = require('electron');

const out = path.resolve(process.argv[2] || path.join('dist', 'shots'));
const root = path.join(__dirname, '..');
const args = ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];

function run(name, settings, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'limitlight-shots-'));
  if (settings) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  const e = { ...process.env, LIMITLIGHT_USER_DATA: dir, ...env };
  delete e.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(electron, args, { cwd: root, env: e, stdio: 'inherit', timeout: 90000 });
  console.log(`shots: ${name} ${r.status === 0 ? 'ok' : 'exit ' + r.status}`);
}

fs.mkdirSync(out, { recursive: true });
run('settings', { firstRunDone: true }, { LIMITLIGHT_DEBUG_SETTINGS_SHOT: path.join(out, 'settings') });
run('setup', null, { LIMITLIGHT_DEBUG_SETTINGS_SHOT: path.join(out, 'setup') });
run('pill', { firstRunDone: true }, {
  LIMITLIGHT_MOCK: '85,97',
  LIMITLIGHT_MOCK_N: '12',
  LIMITLIGHT_MOCK_STATES: '1',
  LIMITLIGHT_ACTIVE: '1',
  LIMITLIGHT_DEBUG_SHOT: path.join(out, 'pill.png'),
});
const n = fs.readdirSync(out, { recursive: true }).filter((f) => String(f).endsWith('.png')).length;
console.log(`shots: ${n} screenshots in ${out}`);
process.exit(n >= 12 ? 0 : 1);
