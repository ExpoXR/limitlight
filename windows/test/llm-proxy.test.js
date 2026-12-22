require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const llm = require('../src/llm');

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('freePort skips taken and busy ports', async () => {
  const busy = net.createServer();
  const port = await listen(busy);
  const got = await llm.freePort(port, new Set());
  assert.ok(got > port);
  assert.equal(await llm.freePort(port + 1, new Set([port + 1])) > port + 1, true);
  busy.close();
});

test('proxy forwards unchanged, counts usage, and cancels upstream when the client leaves', async (t) => {
  let upstreamClosed = false;
  const upstream = http.createServer((req, res) => {
    if (req.url === '/v1/chat') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ echo: body, model: 'llama3.2', usage: { prompt_tokens: 3, completion_tokens: 4 } }));
      });
      return;
    }
    // slow stream for the cancellation case
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"x"}}]}\n\n');
    res.on('close', () => (upstreamClosed = true));
  });
  const upPort = await listen(upstream);
  const port = await llm.freePort(18801, new Set());
  llm.sync([{ id: 'llm:test', port, baseUrl: `http://127.0.0.1:${upPort}` }]);
  t.after(() => {
    llm.stopAll();
    llm.flush();
    upstream.close();
  });
  await sleep(50);

  const res = await fetch(`http://127.0.0.1:${port}/v1/chat`, { method: 'POST', body: 'hello' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).echo, 'hello');
  await sleep(20);
  assert.equal(llm.stats('llm:test').total, 7);
  const [m] = llm.stats('llm:test').models; // per model, as reported, with its own today and total
  assert.deepEqual([m.name, m.today, m.total, m.totalIn, m.totalOut, m.totalEst], ['llama3.2', 7, 7, 3, 4, false]);

  const ac = new AbortController();
  const streamRes = await fetch(`http://127.0.0.1:${port}/stream`, { signal: ac.signal });
  const reader = streamRes.body.getReader();
  await reader.read();
  ac.abort();
  await sleep(100);
  assert.equal(upstreamClosed, true);
  const s = llm.stats('llm:test');
  assert.equal(s.todayEst, true); // partial stream counted as an estimate...
  assert.ok(s.total > 7); // ...on top of the exact 7, which stays exact
});

test('unreachable upstream answers 502 with a JSON error', async (t) => {
  const dead = net.createServer();
  const deadPort = await listen(dead);
  dead.close();
  const port = await llm.freePort(18901, new Set());
  llm.sync([{ id: 'llm:dead', port, baseUrl: `http://127.0.0.1:${deadPort}` }]);
  t.after(() => llm.stopAll());
  await sleep(50);
  const res = await fetch(`http://127.0.0.1:${port}/x`);
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /could not reach/);
});
