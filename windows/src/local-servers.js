// Finds LLM servers running on this PC, on whatever port they use.
// Windows: netstat + tasklist say which program listens where; the ports of known LLM programs (and
// the usual ports, whoever listens there) are asked for their model list. Elsewhere, or if the scan
// fails, only the usual ports are asked. Nothing leaves this PC and nothing is changed.
const { execFile } = require('child_process');

// Usual ports. `path`: where the OpenAI-style API starts, if not at the root.
const USUAL = [
  { name: 'Ollama', port: 11434 },
  { name: 'LM Studio', port: 1234 },
  { name: 'llama.cpp', port: 8080 },
  { name: 'vLLM', port: 8000 },
  { name: 'Jan', port: 1337 },
  { name: 'GPT4All', port: 4891 },
  { name: 'KoboldCpp', port: 5001 },
  { name: 'Text generation web UI', port: 5000 },
  { name: 'LiteLLM', port: 4000 },
  { name: 'Docker Model Runner', port: 12434, path: '/engines' },
];
// Programs by .exe name. No name: a host that may run anything (vLLM and friends run in Python, WSL or
// Docker), so it only counts when it really answers with a model list.
const PROGRAMS = [
  [/^ollama/i, 'Ollama'],
  [/^(lm studio|lms|llmster)/i, 'LM Studio'],
  [/^(llama-server|llama-swap|llamafile)/i, 'llama.cpp'],
  [/^koboldcpp/i, 'KoboldCpp'],
  [/^jan\b/i, 'Jan'],
  [/^local-?ai/i, 'LocalAI'],
  [/^lemonade/i, 'Lemonade'],
  [/^(foundry|inference\.service\.agent)/i, 'Foundry Local'],
  [/^msty/i, 'Msty'],
  [/^(python|pythonw|uv|wslrelay|com\.docker\.backend|docker)/i, null],
];
// What a model list says about its server ("owned_by").
const OWNERS = { library: 'Ollama', llamacpp: 'llama.cpp', vllm: 'vLLM', koboldcpp: 'KoboldCpp', sglang: 'SGLang' };

// `netstat -ano` -> [{ host, port, pid }], listening TCP only. The state column is translated on a
// non-English Windows, so a listener is recognised by its empty remote address instead. Pure.
function parseNetstat(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+.*?(\d+)\s*$/i.exec(line);
    if (m) out.push({ host: m[1], port: Number(m[2]), pid: Number(m[3]) });
  }
  return out;
}

// `tasklist /FO CSV /NH` -> Map pid -> program name. Pure.
function parseTasklist(text) {
  const out = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)"/.exec(line);
    if (m) out.set(Number(m[2]), m[1]);
  }
  return out;
}

const ANY = /^(0\.0\.0\.0|\[::\]|\[::1\]|127\.\d+\.\d+\.\d+)$/; // reachable as localhost

// Which addresses to ask: [{ name, baseUrl, sure }]. listeners null = unknown, ask every usual port.
// sure: the program is an LLM server, so "needs a key" (401/403) is believed. Pure.
function candidates(listeners, programs, ownPorts = []) {
  const out = new Map();
  const add = (host, port, name, sure, path = '') => {
    if (ownPorts.includes(port)) return;
    const baseUrl = `http://${ANY.test(host) ? 'localhost' : host}:${port}${path}`;
    const old = out.get(baseUrl);
    if (!old || (sure && !old.sure)) out.set(baseUrl, { name, baseUrl, sure });
  };
  if (!listeners) {
    for (const u of USUAL) add('127.0.0.1', u.port, u.name, false, u.path);
    return [...out.values()];
  }
  for (const l of listeners) {
    const usual = USUAL.find((u) => u.port === l.port);
    const program = PROGRAMS.find(([re]) => re.test(programs.get(l.pid) || ''));
    if (!usual && !program) continue;
    add(l.host, l.port, (program && program[1]) || (usual && usual.name) || null, !!(program && program[1]), usual && usual.path);
  }
  return [...out.values()];
}

// Model list of any known server kind -> names, or null when this is no model list at all (many
// programs answer unknown paths with 200 and an error in JSON, LM Studio included). Pure.
function modelNames(j) {
  if (!j || typeof j !== 'object') return null;
  const list = j.data || j.models;
  if (!Array.isArray(list)) return j.object === 'list' || 'models' in j ? [] : null; // Ollama without models: null
  return list.map((m) => m && (m.id || m.name || m.model)).filter((x) => typeof x === 'string');
}

// -> { models, owner } | { needsKey: true } | null. OpenAI-style first, then Ollama's own list.
async function askModels(baseUrl, ms = 2000) {
  let needsKey = false;
  for (const p of ['/v1/models', '/api/tags']) {
    try {
      const r = await fetch(baseUrl + p, { signal: AbortSignal.timeout(ms), redirect: 'error' });
      if (r.status === 401 || r.status === 403) needsKey = true;
      const j = r.ok ? await r.json().catch(() => null) : null;
      const models = modelNames(j);
      if (models) return { models, owner: (Array.isArray(j.data) && j.data[0] && j.data[0].owned_by) || null };
      if (!r.ok) await r.body?.cancel();
    } catch (e) {
      if (e.name === 'TimeoutError' || (e.cause && e.cause.code === 'ECONNREFUSED')) break;
    }
  }
  return needsKey ? { needsKey } : null;
}

const run = (file, args) => new Promise((res) => execFile(file, args, { windowsHide: true, timeout: 8000, maxBuffer: 16e6 }, (err, out) => res(err ? null : out)));
async function scan() {
  if (process.platform !== 'win32') return {};
  const [net, tasks] = await Promise.all([run('netstat', ['-ano']), run('tasklist', ['/FO', 'CSV', '/NH'])]);
  return net && tasks ? { listeners: parseNetstat(net), programs: parseTasklist(tasks) } : {};
}

// -> [{ name, baseUrl, models, loaded, needsKey }]
async function detect(ownPorts = [], { listeners, programs } = {}) {
  if (!listeners) ({ listeners, programs } = await scan());
  const found = await Promise.all(
    candidates(listeners, programs, ownPorts).map(async (c) => {
      const a = await askModels(c.baseUrl);
      if (!a || (a.needsKey && !c.sure)) return null;
      const name = (c.sure && c.name) || OWNERS[a.owner] || c.name || `Local server (port ${new URL(c.baseUrl).port})`;
      const ps = name === 'Ollama' ? await fetch(`${c.baseUrl}/api/ps`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).catch(() => null) : null;
      const loaded = ((ps && ps.models) || []).map((m) => m.name || m.model);
      return { name, baseUrl: c.baseUrl, models: a.models || [], loaded, needsKey: !!a.needsKey };
    })
  );
  return found.filter(Boolean);
}

// Models installed on one server. [] if unreachable.
const listModels = async (baseUrl) => (await askModels(baseUrl))?.models || [];

module.exports = { detect, listModels, modelNames, parseNetstat, parseTasklist, candidates };
