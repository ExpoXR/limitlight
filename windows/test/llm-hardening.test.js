require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const llm = require('../src/llm');

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextPort = 19100;

// Starts a proxy for one LLM in front of `upstream` (an http handler) and returns helpers.
async function proxy(t, upstreamHandler, extra = {}) {
  const upstream = http.createServer(upstreamHandler);
  const upPort = await listen(upstream);
  const port = await llm.freePort(nextPort, new Set());
  nextPort = port + 1;
  const id = `llm:t${port}`;
  llm.sync([{ id, port, baseUrl: `http://127.0.0.1:${upPort}`, ...extra }]);
  await sleep(30);
  t.after(() => {
    llm.sync([]);
    upstream.closeAllConnections();
    upstream.close();
  });
  return { id, port, upPort, url: (p = '/') => `http://127.0.0.1:${port}${p}` };
}

// Raw request so Origin / Sec-Fetch-Site / hop headers are sent exactly as given.
function raw(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('target validation: schemes, credentials, query/fragment, self-loop, remote flag', () => {
  assert.deepEqual(llm.validateTarget('http://localhost:11434/', []), { ok: true, baseUrl: 'http://localhost:11434', remote: false });
  assert.deepEqual(llm.validateTarget(' https://api.openai.com/v1/ '), { ok: true, baseUrl: 'https://api.openai.com/v1', remote: true });
  for (const bad of ['ftp://x', 'nonsense', 'http://user:pw@localhost:1', 'http://localhost:1/#x', 'http://localhost:1/?a=1']) {
    assert.equal(llm.validateTarget(bad).ok, false, bad);
  }
  assert.equal(llm.validateTarget('http://127.0.0.1:8801', [8801]).ok, false); // itself
  assert.equal(llm.validateTarget('http://localhost:8802', [8801, 8802]).ok, false); // another LimitLight proxy
  assert.equal(llm.validateTarget('http://192.168.1.5:8801', [8801]).ok, true); // same port, other machine
});

test('a self-looping LLM never starts a server', async () => {
  llm.sync([{ id: 'llm:loop', port: 19050, baseUrl: 'http://127.0.0.1:19050' }]);
  await sleep(20);
  assert.match(llm.status('llm:loop').error, /LimitLight address/);
  assert.equal(llm.status('llm:loop').listening, false);
  llm.sync([]);
});

test('browser requests are refused; desktop clients pass', async (t) => {
  const p = await proxy(t, (req, res) => res.end('ok'));
  assert.equal((await raw(p.port, { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await raw(p.port, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await raw(p.port, { headers: { 'sec-fetch-site': 'none' } })).status, 200); // typed into the address bar
  assert.equal((await raw(p.port)).status, 200);
});

test('standing in for Ollama ("count every app"): browser requests pass with Origin, Ollama decides', async (t) => {
  let origin = null;
  const p = await proxy(t, (req, res) => {
    origin = req.headers.origin;
    res.end('ok');
  }, { takeover: true });
  assert.equal((await raw(p.port, { headers: { origin: 'http://localhost:3000' } })).status, 200);
  assert.equal(origin, 'http://localhost:3000'); // forwarded untouched for Ollama's OLLAMA_ORIGINS check
});

test('with an access token: required for everyone, accepted from browsers, never forwarded', async (t) => {
  let seen = null;
  const p = await proxy(t, (req, res) => {
    seen = req.headers;
    res.end('ok');
  }, { token: 'local-secret-token' });
  assert.equal((await raw(p.port)).status, 401);
  assert.equal((await raw(p.port, { headers: { 'x-limitlight-token': 'wrong' } })).status, 401);
  const r = await raw(p.port, { headers: { origin: 'https://app.example', 'x-limitlight-token': 'local-secret-token', authorization: 'Bearer sk-upstream-key' } });
  assert.equal(r.status, 200);
  assert.equal(seen['x-limitlight-token'], undefined);
  assert.equal(seen.authorization, 'Bearer sk-upstream-key'); // the upstream's own key passes through
  await raw(p.port, { headers: { authorization: 'Bearer local-secret-token' } });
  assert.equal(seen.authorization, undefined); // our token in Authorization is stripped
});

test('hop-by-hop headers are stripped both ways, host is rewritten, 4xx/5xx and redirects pass through', async (t) => {
  let seen = null;
  const p = await proxy(t, (req, res) => {
    seen = req.headers;
    if (req.url === '/missing') return res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"nope"}');
    if (req.url === '/boom') return res.writeHead(500).end('server error');
    if (req.url === '/moved') return res.writeHead(302, { location: '/elsewhere' }).end();
    res.writeHead(200, { 'keep-alive': 'timeout=99', 'x-custom': 'kept', 'x-drop-me': '1', connection: 'x-drop-me' });
    res.end('ok');
  });
  const r = await raw(p.port, { headers: { 'proxy-authorization': 'Basic abc', te: 'trailers', 'x-hop': '1', connection: 'x-hop' } });
  assert.equal(seen['proxy-authorization'], undefined);
  assert.equal(seen.te, undefined);
  assert.equal(seen['x-hop'], undefined);
  assert.equal(seen.host, `127.0.0.1:${p.upPort}`);
  assert.equal(r.headers['x-custom'], 'kept');
  assert.equal(r.headers['x-drop-me'], undefined);
  assert.notEqual(r.headers['keep-alive'], 'timeout=99'); // upstream's; our own server may add its own
  const missing = await raw(p.port, { path: '/missing' });
  assert.deepEqual([missing.status, missing.body], [404, '{"error":"nope"}']);
  assert.equal((await raw(p.port, { path: '/boom' })).status, 500);
  const moved = await raw(p.port, { path: '/moved' });
  assert.deepEqual([moved.status, moved.headers.location], [302, '/elsewhere']); // not followed
  assert.equal(llm.status(p.id).lastError.category, 'upstream HTTP 302');
  assert.equal((await raw(p.port, { method: 'HEAD' })).status, 200);
});

test('oversized request body gets 413 (declared or streamed)', async (t) => {
  const p = await proxy(t, (req, res) => req.resume().on('end', () => res.end('ok')));
  const old = llm.limits.maxBodyBytes;
  llm.limits.maxBodyBytes = 1000;
  t.after(() => (llm.limits.maxBodyBytes = old));
  assert.equal((await raw(p.port, { method: 'POST', headers: { 'content-length': '5000' }, body: 'x'.repeat(5000) })).status, 413);
  const chunked = await raw(p.port, { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: 'x'.repeat(5000) }).catch(() => ({ status: 'reset' }));
  assert.ok(chunked.status === 413 || chunked.status === 'reset');
});

test('a hanging upstream times out with 504 and is recorded', async (t) => {
  const p = await proxy(t, () => {}); // never answers
  const old = llm.limits.idleMs;
  llm.limits.idleMs = 200;
  t.after(() => (llm.limits.idleMs = old));
  const r = await raw(p.port);
  assert.equal(r.status, 504);
  assert.equal(llm.status(p.id).lastError.category, 'timeout');
  assert.equal(llm.status(p.id).active, 0);
});

test('concurrency cap answers 503 with Retry-After instead of queueing forever', async (t) => {
  const hold = [];
  const p = await proxy(t, (req, res) => hold.push(res));
  const old = llm.limits.maxPerProxy;
  llm.limits.maxPerProxy = 2;
  t.after(() => (llm.limits.maxPerProxy = old));
  const a = raw(p.port);
  const b = raw(p.port);
  await sleep(80);
  const c = await raw(p.port);
  assert.equal(c.status, 503);
  assert.equal(c.headers['retry-after'], '1');
  hold.forEach((res) => res.end('done'));
  assert.deepEqual([(await a).status, (await b).status], [200, 200]);
  assert.equal(llm.status(p.id).active, 0);
});

test('WebSocket upgrades are refused with 501', async (t) => {
  const p = await proxy(t, (req, res) => res.end());
  const reply = await new Promise((resolve) => {
    const s = net.connect(p.port, '127.0.0.1', () => s.write('GET / HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));
    let d = '';
    s.on('data', (c) => (d += c));
    s.on('close', () => resolve(d));
  });
  assert.match(reply, /^HTTP\/1\.1 501/);
});

test('backpressure: a client that stops reading pauses the upstream', async (t) => {
  let blocked = false;
  const p = await proxy(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream' });
    const chunk = Buffer.alloc(64 * 1024, 120);
    let sent = 0;
    const pump = () => {
      while (sent < 64 * 1024 * 1024) {
        sent += chunk.length;
        if (!res.write(chunk)) {
          blocked = true;
          return res.once('drain', pump);
        }
      }
      res.end();
    };
    pump();
  });
  const sock = net.connect(p.port, '127.0.0.1', () => sock.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n'));
  sock.pause(); // read nothing
  await sleep(400);
  assert.equal(blocked, true); // upstream had to wait instead of the proxy buffering 64 MB
  sock.destroy();
});

test('shutdown: requests arriving while stopping get 503', async (t) => {
  const p = await proxy(t, (req, res) => res.end('ok'));
  const server = http.createServer();
  t.after(() => server.close());
  // stopAll closes listeners; a request already accepted on a kept-alive socket still gets an answer
  const agent = new http.Agent({ keepAlive: true });
  await new Promise((r) => http.get(p.url('/'), { agent }, (res) => res.resume().on('end', r)));
  llm.stopAll();
  const r = await new Promise((resolve) => http.get(p.url('/'), { agent }, (res) => resolve(res.statusCode)).on('error', () => resolve('closed')));
  assert.ok(r === 503 || r === 'closed');
  agent.destroy();
});

test('test connection uses the model list, never a generation', async (t) => {
  const hits = [];
  const up = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === '/api/tags') return res.end('{"models":[]}');
    res.writeHead(404).end();
  });
  const port = await listen(up);
  t.after(() => up.close());
  assert.deepEqual(await llm.testUpstream(`http://127.0.0.1:${port}`), { ok: true, detail: 'Reachable (/api/tags answered 200)' });
  assert.deepEqual(hits, ['/v1/models', '/api/tags']);
  const dead = await llm.testUpstream('http://127.0.0.1:1');
  assert.equal(dead.ok, false);
});

test('slowloris: a client that never finishes its headers is cut off', async (t) => {
  const old = llm.limits.headersTimeoutMs;
  llm.limits.headersTimeoutMs = 300; // applies to servers started from now on
  t.after(() => (llm.limits.headersTimeoutMs = old));
  const p = await proxy(t, (req, res) => res.end('ok'));
  const started = Date.now();
  const closedAfter = await new Promise((resolve) => {
    const s = net.connect(p.port, '127.0.0.1', () => s.write('GET / HTTP/1.1\r\nHost: x\r\nX-Slow: '));
    s.on('data', () => {});
    s.on('close', () => resolve(Date.now() - started));
    setTimeout(() => s.destroy(), 5000);
  });
  assert.ok(closedAfter < 3000, `closed after ${closedAfter} ms`);
});
