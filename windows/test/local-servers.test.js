require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { parseNetstat, parseTasklist, candidates, detect, listModels } = require('../src/local-servers');

test('netstat: listeners only, IPv4 and IPv6, whatever the Windows language', () => {
  const text = [
    'Aktive Verbindungen',
    '  Proto  Lokale Adresse         Remoteadresse          Status           PID',
    '  TCP    127.0.0.1:11434        0.0.0.0:0              ABHÖREN         4711',
    '  TCP    [::1]:1234             [::]:0                 LISTENING       12',
    '  TCP    192.168.1.5:50000      140.82.112.3:443       HERGESTELLT     99',
    '  UDP    0.0.0.0:5353           *:*                                    77',
  ].join('\r\n');
  assert.deepEqual(parseNetstat(text), [
    { host: '127.0.0.1', port: 11434, pid: 4711 },
    { host: '[::1]', port: 1234, pid: 12 },
  ]);
  assert.deepEqual([...parseTasklist('"LM Studio.exe","12","Console","1","1.234 K"\r\n"ollama.exe","4711","Console","1","9 K"')], [[12, 'LM Studio.exe'], [4711, 'ollama.exe']]);
});

test('candidates: LLM programs on any port, usual ports, nothing else, never our own', () => {
  const programs = new Map([[1, 'LM Studio.exe'], [2, 'chrome.exe'], [3, 'python.exe'], [4, 'node.exe'], [5, 'LimitLight.exe']]);
  const l = (port, pid, host = '127.0.0.1') => ({ host, port, pid });
  const c = candidates([l(5555, 1), l(5555, 1, '[::1]'), l(9222, 2), l(7777, 3), l(8080, 4), l(8801, 5), l(11434, 5), l(1234, 1, '192.168.1.5')], programs, [8801, 11434]);
  assert.deepEqual(c, [
    { name: 'LM Studio', baseUrl: 'http://localhost:5555', sure: true },
    { name: null, baseUrl: 'http://localhost:7777', sure: false },
    { name: 'llama.cpp', baseUrl: 'http://localhost:8080', sure: false },
    { name: 'LM Studio', baseUrl: 'http://192.168.1.5:1234', sure: true },
  ]);
  const all = candidates(null, null, [11434]);
  assert.ok(all.some((x) => x.baseUrl === 'http://localhost:12434/engines') && !all.some((x) => x.baseUrl.endsWith(':11434')));
});

test('detect: real model lists count, other web servers do not, locked servers need an LLM program', async (t) => {
  const serve = (fn) => new Promise((res) => {
    const s = http.createServer((q, r) => {
      const [status, body] = fn(q.url);
      r.writeHead(status, { 'content-type': 'application/json' });
      r.end(JSON.stringify(body));
    });
    t.after(() => s.close());
    s.listen(0, '127.0.0.1', () => res(s.address().port));
  });
  const vllm = await serve((u) => (u === '/v1/models' ? [200, { object: 'list', data: [{ id: 'qwen3', owned_by: 'vllm' }] }] : [404, {}]));
  const oldOllama = await serve((u) => (u === '/api/tags' ? [200, { models: [{ name: 'llama3:8b' }] }] : u === '/api/ps' ? [200, { models: [{ name: 'llama3:8b' }] }] : [404, {}]));
  const website = await serve(() => [200, { error: 'Unexpected endpoint' }]);
  const locked = await serve(() => [401, {}]);
  const listeners = [[vllm, 1], [oldOllama, 2], [website, 1], [locked, 1], [locked, 3]].map(([port, pid]) => ({ host: '127.0.0.1', port, pid }));
  const programs = new Map([[1, 'python.exe'], [2, 'ollama.exe'], [3, 'LM Studio.exe']]);
  const url = (p) => `http://localhost:${p}`;
  assert.deepEqual(await detect([], { listeners, programs }), [
    { name: 'vLLM', baseUrl: url(vllm), models: ['qwen3'], loaded: [], needsKey: false },
    { name: 'Ollama', baseUrl: url(oldOllama), models: ['llama3:8b'], loaded: ['llama3:8b'], needsKey: false },
    { name: 'LM Studio', baseUrl: url(locked), models: [], loaded: [], needsKey: true },
  ]);
  assert.deepEqual(await detect([], { listeners: listeners.slice(2, 4), programs }), []);
  assert.deepEqual(await listModels(url(oldOllama)), ['llama3:8b']);
  assert.deepEqual(await listModels(url(website)), []);
});
