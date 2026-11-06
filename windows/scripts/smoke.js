// Starts the real app with mock usage data, waits for the built-in debug screenshot
// (LIMITLIGHT_DEBUG_SHOT in main.js), and fails unless a non-empty PNG appears.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const electron = require('electron');

const out = path.resolve(process.argv[2] || path.join('dist', 'smoke.png'));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.rmSync(out, { force: true });
const env = {
  ...process.env,
  LIMITLIGHT_MOCK: '85,97',
  LIMITLIGHT_MOCK_N: '6',
  LIMITLIGHT_MOCK_STATES: '1',
  LIMITLIGHT_ACTIVE: '1', // every mock provider "in use": shows the multi-colour orbit
  LIMITLIGHT_DEBUG_SHOT: out,
  LIMITLIGHT_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'limitlight-smoke-')),
};
delete env.ELECTRON_RUN_AS_NODE;

const args = ['.'];
if (process.platform === 'linux') args.push('--no-sandbox'); // containers have no user namespaces
const child = spawn(electron, args, { cwd: path.join(__dirname, '..'), env, stdio: 'inherit' });
const timer = setTimeout(() => {
  console.error('smoke: timed out after 60s');
  child.kill();
}, 60000);
child.on('exit', () => {
  clearTimeout(timer);
  const ok = fs.existsSync(out) && fs.statSync(out).size > 1000;
  console.log(ok ? `smoke: ok, screenshot at ${out}` : 'smoke: FAILED, no screenshot');
  process.exit(ok ? 0 : 1);
});
