// Where LimitLight keeps its files, where the CLIs keep theirs, and how a CLI is found on this PC.
// LIMITLIGHT_USER_DATA lets tests (and portable runs) point every store at a temporary folder
// without loading Electron.
const { execFile } = require('child_process');
const dns = require('dns');
const fs = require('fs');
const os = require('os');
const path = require('path');

const userData = () => process.env.LIMITLIGHT_USER_DATA || require('electron').app.getPath('userData');

// The CLIs' own folders. Claude Code honours CLAUDE_CONFIG_DIR and Codex honours CODEX_HOME; so must
// we (login, usage logs and activity), or their users show as "Not linked".
const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const codexDir = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

const run = (file, args, env) =>
  new Promise((res) => execFile(file, args, { windowsHide: true, timeout: 15000, ...(env ? { env } : {}) }, (err, out) => res(err ? null : String(out))));

// ---------- PATH as Windows has it now ----------
// Not the PATH LimitLight started with: a CLI installed since then is found, and the sign-in
// terminal can run it. .NET expands %VARS% and, with UTF-8 output, keeps non-ASCII folders
// (C:\Users\Jürgen) intact; `reg query` does neither. Cached for 30 s.
const PS_PATH = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')";
let pathCache = { at: 0, value: '' };
let pathLookupOk = true; // for Diagnostics: did the last PowerShell lookup return a value?
async function freshPath({ fresh = false } = {}) {
  if (!fresh && Date.now() - pathCache.at < 30000) return pathCache.value;
  const out = process.platform === 'win32' ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_PATH]) : null;
  pathLookupOk = process.platform !== 'win32' || out !== null;
  if (!pathLookupOk) require('./log').log.warn('[path] PowerShell PATH lookup failed; using startup PATH');
  const value = (out || '').trim().split(';').filter(Boolean).join(';') || process.env.PATH || '';
  pathCache = { at: Date.now(), value };
  return value;
}
const pathLookupHealthy = () => pathLookupOk;

// ---------- find a CLI, returning its full path ----------
// A full path, not just "found": the Windows installers rarely put the CLI on PATH, and the sign-in
// terminal must run the exact binary. Cached per CLI for 30 s (the account list reloads often).
const foundCli = new Map(); // cli -> { at, pathValue }
const RUNNABLE = /\.(exe|cmd|bat|com)$/i; // a bare shell shim (e.g. npm\codex) cannot run from cmd

// Known install folders, checked without starting a process, so a common install never waits on
// PowerShell: Claude's native installer (~/.local/bin), npm global, and WinGet links.
function knownClis(cli, env) {
  const home = env.USERPROFILE || os.homedir();
  return [
    path.join(home, '.local', 'bin', `${cli}.exe`),
    env.APPDATA && path.join(env.APPDATA, 'npm', `${cli}.cmd`),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', `${cli}.exe`),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, cli, 'bin', `${cli}.exe`), // Antigravity CLI (agy)
  ].filter(Boolean);
}

// The official VS Code extensions ship the same CLI, so people who only use an editor need no
// separate install. Newest extension version first, in every VS Code based editor's folder.
const EDITORS = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf', '.antigravity'];
const IN_EXTENSION = {
  claude: { id: /^anthropic\.claude-code-/, files: ['resources/native-binary/claude.exe'] },
  codex: { id: /^openai\.chatgpt-/, files: ['bin/windows-x86_64/codex.exe', 'bin/windows-aarch64/codex.exe'] },
};
function extensionCli(cli, env) {
  const ext = IN_EXTENSION[cli];
  if (!ext) return null;
  const home = env.USERPROFILE || os.homedir();
  return newest(EDITORS.flatMap((e) => {
    const dir = path.join(home, e, 'extensions');
    return subDirs(dir).filter((n) => ext.id.test(n)).flatMap((n) => ext.files.map((f) => path.join(dir, n, f)));
  }));
}
function subDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}
const newest = (files) => files.filter((f) => fs.existsSync(f)).sort((a, b) => safeMtime(b) - safeMtime(a))[0] || null;

// The Claude Code that Claude Desktop ships, newest version first. The same signed Anthropic binary
// the Desktop app runs itself; a stand-alone CLI is always preferred, so this is a last resort.
function desktopClaude(env) {
  const roots = [
    env.APPDATA && path.join(env.APPDATA, 'Claude', 'claude-code'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Packages'),
  ].filter(Boolean);
  for (const root of roots) {
    const base = root.endsWith('Packages') ? packagedClaudeRoot(root) : root;
    const found = base && newest(subDirs(base).map((n) => path.join(base, n, 'claude.exe')));
    if (found) return found;
  }
  return null;
}
function packagedClaudeRoot(packages) {
  try {
    const pkg = fs.readdirSync(packages).find((n) => /^Claude_/.test(n));
    return pkg && path.join(packages, pkg, 'LocalCache', 'Roaming', 'Claude', 'claude-code');
  } catch {
    return null;
  }
}
const safeMtime = (f) => {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};

async function whereCli(cli, fresh) {
  const out = await run('where', [cli], { ...process.env, PATH: await freshPath({ fresh }) });
  if (!out) return null;
  const lines = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return lines.find((l) => RUNNABLE.test(l)) || null;
}

async function findCli(cli, { fresh = false, env = process.env } = {}) {
  if (!cli) return null;
  const c = foundCli.get(cli);
  if (!fresh && c && Date.now() - c.at < 30000) return c.pathValue;
  let pathValue = knownClis(cli, env).find((f) => fs.existsSync(f)) || null;
  if (!pathValue && process.platform === 'win32') pathValue = await whereCli(cli, fresh);
  if (!pathValue) pathValue = extensionCli(cli, env);
  if (!pathValue && cli === 'claude') pathValue = desktopClaude(env);
  foundCli.set(cli, { at: Date.now(), pathValue });
  return pathValue;
}

// Runs a CLI found above, unseen and with closed stdin (so it can never wait for an answer).
// -> { ok: exit code 0, out }. npm's .cmd shims only start through cmd.exe; args are our own constants.
async function runCli(file, args, { timeout = 20000, env } = {}) {
  const shim = /\.(cmd|bat)$/i.test(file);
  const opts = { windowsHide: true, timeout, cwd: os.homedir(), windowsVerbatimArguments: shim, env: { ...process.env, PATH: await freshPath(), ...env } };
  return new Promise((res) => {
    const child = execFile(shim ? 'cmd.exe' : file, shim ? ['/d', '/s', '/c', `""${file}" ${args.join(' ')}"`] : args, opts, (err, out) => res({ ok: !err, out: String(out || '') }));
    if (!child.stdin) return;
    child.stdin.on('error', () => {});
    child.stdin.end();
  });
}

// Is the network up? Tells "the login ended" from "the PC just started and has no Wi-Fi yet".
const online = (host) => dns.promises.lookup(host).then(() => true, () => false);

// ---------- WSL user homes ----------
// Only distros that are already running, so a check never boots a WSL VM. Cached for 5 min.
// Returns each user's home directory (\\wsl.localhost\<distro>\home\<user>); callers append their
// own sub-folder (.claude, .codex, .gemini, .hermes).
let wslCache = { at: 0, homes: [] };
function wslHomes() {
  if (process.platform !== 'win32' || Date.now() - wslCache.at < 300000) return Promise.resolve(wslCache.homes);
  return new Promise((res) =>
    execFile('wsl.exe', ['-l', '-q', '--running'], { windowsHide: true, timeout: 5000, encoding: 'buffer' }, (err, out) => {
      const homes = [];
      // wsl.exe writes UTF-16LE
      for (const d of err ? [] : out.toString('utf16le').replace(/\0/g, '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        const base = `\\\\wsl.localhost\\${d}\\home`;
        try {
          for (const u of fs.readdirSync(base)) homes.push(path.join(base, u));
        } catch {}
      }
      wslCache = { at: Date.now(), homes };
      res(homes);
    })
  );
}

// ---------- find a CLI's config/login home ----------
// The native folder first, then the same-named folder in each running WSL user's home. The first one
// that holds a marker (login or data) wins, or null. A CLI installed inside WSL keeps its login in
// the Linux home, which the Windows profile never sees.
async function findHome(name, nativeDir, markers) {
  const candidates = [nativeDir, ...(await wslHomes()).map((h) => path.join(h, name))];
  const hit = (dir) => markers.some((m) => fs.existsSync(path.join(dir, m)));
  return candidates.find(hit) || null;
}

// Everything the account list caches: cleared by Re-check / Detect so a just-installed CLI or a
// just-finished WSL sign-in shows up at once.
function resetCaches() {
  pathCache = { at: 0, value: '' };
  foundCli.clear();
  wslCache = { at: 0, homes: [] };
}

module.exports = { userData, claudeDir, codexDir, freshPath, findCli, runCli, online, wslHomes, findHome, resetCaches, pathLookupHealthy };
