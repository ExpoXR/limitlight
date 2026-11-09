// "Count every app" for Ollama: Ollama moves to 127.0.0.1:11435 and LimitLight's proxy takes Ollama's
// usual port 11434, so every app is counted without changing its settings. Windows with the native
// Ollama app only. The move is a user environment variable (OLLAMA_HOST), so Ollama's own autostart
// keeps it; turning it off removes the variable again. Both ways restart Ollama.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFile, spawn } = require('child_process');

const USUAL_PORT = 11434;
const MOVED = '127.0.0.1:11435';
const DIR = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama');
const APP = path.join(DIR, 'ollama app.exe'); // tray app; starts `ollama serve` itself
const CLI = path.join(DIR, 'ollama.exe');

const installed = () => process.platform === 'win32' && (fs.existsSync(APP) || fs.existsSync(CLI));
// An OLLAMA_HOST the user set for their own reasons (LAN access, other port) is never overwritten.
const foreignHost = () => (process.env.OLLAMA_HOST && process.env.OLLAMA_HOST !== MOVED ? process.env.OLLAMA_HOST : null);

// http://localhost:11434, http://127.0.0.1:11434 -> true. Pure.
function isUsual(baseUrl) {
  try {
    const u = new URL(baseUrl);
    return /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(u.hostname) && Number(u.port) === USUAL_PORT;
  } catch {
    return false;
  }
}

const run = (file, args) => new Promise((res) => execFile(file, args, { windowsHide: true, timeout: 15000 }, (err) => res(!err)));

// .NET sets or removes the user variable and tells Windows about it (reg.exe would not), so Ollama
// started later from the Start menu or at sign-in sees it.
const persist = (host) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Environment]::SetEnvironmentVariable('OLLAMA_HOST', ${host ? `'${host}'` : '$null'}, 'User')`]);

async function stopOllama() {
  await run('taskkill', ['/IM', 'ollama app.exe', '/F']);
  await run('taskkill', ['/IM', 'ollama.exe', '/F']);
}

function startOllama(host) {
  const env = { ...process.env };
  if (host) env.OLLAMA_HOST = host;
  else delete env.OLLAMA_HOST;
  const app = fs.existsSync(APP);
  spawn(app ? APP : CLI, app ? [] : ['serve'], { detached: true, stdio: 'ignore', windowsHide: !app, env }).unref();
}

const portFree = (port) =>
  new Promise((res) => {
    const s = net.createServer();
    s.once('error', () => res(false));
    s.once('listening', () => s.close(() => res(true)));
    s.listen(port, '127.0.0.1');
  });
async function waitFree(port, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await portFree(port)) return true;
  return false;
}

// on: Ollama -> 11435, then applyProxy() puts LimitLight on 11434. off: the reverse.
// applyProxy saves the LLM entry and restarts the proxies (main.js).
async function move(on, applyProxy) {
  if (!(await persist(on ? MOVED : null))) return { ok: false, error: 'Windows refused to change the OLLAMA_HOST setting.' };
  await stopOllama();
  if (on && !(await waitFree(USUAL_PORT))) {
    await persist(null);
    startOllama(null);
    return { ok: false, error: `Port ${USUAL_PORT} stayed busy after Ollama stopped. Nothing was changed.` };
  }
  await applyProxy();
  if (!on) await waitFree(USUAL_PORT);
  startOllama(on ? MOVED : null);
  return { ok: true };
}

module.exports = { installed, foreignHost, isUsual, move, USUAL_PORT, MOVED_URL: `http://${MOVED}` };
