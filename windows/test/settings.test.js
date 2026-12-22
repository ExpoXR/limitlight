require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitize, defaults } = require('../src/settings');

test('defaults survive sanitize unchanged', () => {
  const s = sanitize({ ...defaults });
  assert.equal(s.refreshSec, 30);
  assert.deepEqual(s.glass, defaults.glass);
  assert.equal(s.orbit, true);
  assert.deepEqual(s.llms, []);
});

test('bad values fall back or clamp', () => {
  const s = sanitize({ ...defaults, glass: { color: 'red', alpha: 7 }, refreshSec: 0.2, orbit: 0 });
  assert.equal(s.glass.color, defaults.glass.color);
  assert.equal(s.glass.alpha, 1);
  assert.equal(s.refreshSec, 1);
  assert.equal(s.orbit, true); // only an explicit false disables it
  assert.equal(sanitize({ ...defaults, refreshSec: 1e9 }).refreshSec, 86400);
  assert.equal(sanitize({ ...defaults, refreshSec: 'x' }).refreshSec, 30);
});

test('invalid LLM rows are dropped, valid rows normalised', () => {
  const s = sanitize({
    ...defaults,
    llms: [
      { id: 'llm:a', name: 'A'.repeat(60), baseUrl: 'http://localhost:11434/// ', port: 8801, color: 'nope' },
      { id: 'llm:b', baseUrl: 'ftp://x', port: 8802 },
      { id: 'llm:d', baseUrl: ' http://x', port: 8804 }, // leading space: dropped (the UI trims before saving)
      { id: 'llm:c', baseUrl: 'http://x', port: '8803' },
      null,
    ],
  });
  assert.equal(s.llms.length, 1);
  assert.equal(s.llms[0].name.length, 40);
  assert.equal(s.llms[0].baseUrl, 'http://localhost:11434');
  assert.equal(s.llms[0].color, '#fbbf24');
  assert.equal(s.llms[0].enabled, true);
});

test('provider colours must be #rrggbb; enabled defaults true', () => {
  const s = sanitize({ ...defaults, providers: { claude: { color: '#ABCDEF', enabled: false }, codex: { color: 'blue' } } });
  assert.deepEqual(s.providers.claude, { color: '#ABCDEF', enabled: false, models: {}, group: false });
  assert.deepEqual(s.providers.codex, { color: undefined, enabled: true, models: {}, group: false });
});

test('tracked models: { name: { color } }, bad colours fall back, junk dropped, at most 50', () => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`m${i}`, { color: '#000000' }]));
  const s = sanitize({ ...defaults, providers: { ollama: { models: { 'qwen3:4b': { color: '#34D399' }, bad: { color: 'red' } } } }, llms: [{ id: 'llm:a', baseUrl: 'http://localhost:11434', port: 8801, models: many }] });
  assert.deepEqual(s.providers.ollama.models, { 'qwen3:4b': { color: '#34D399' }, bad: { color: '#fbbf24' } });
  assert.equal(Object.keys(s.llms[0].models).length, 50);
  assert.deepEqual(sanitize({ ...defaults, llms: [{ id: 'llm:b', baseUrl: 'http://x', port: 1, models: ['x'] }] }).llms[0].models, {});
});

test('display: ticked models replace their source; grouped or nothing ticked shows the source alone', () => {
  const { displayMode } = require('../src/settings');
  assert.equal(displayMode({ models: { a: { color: '#000000' } } }), 'models');
  assert.equal(displayMode({ models: { a: { color: '#000000' } }, group: true }), 'source');
  assert.equal(displayMode({ models: {} }), 'source');
  assert.equal(displayMode(undefined), 'source');
});

test('island corner radius: default 20, whole px, clamped to 0-24', () => {
  assert.equal(sanitize({ ...defaults }).radius, 20);
  assert.equal(sanitize({ ...defaults, radius: 3.6 }).radius, 4);
  assert.equal(sanitize({ ...defaults, radius: -5 }).radius, 0);
  assert.equal(sanitize({ ...defaults, radius: 99 }).radius, 24);
  assert.equal(sanitize({ ...defaults, radius: 'round' }).radius, 20);
});

test('glass: border/reflection colour defaults to white; opacity never below the 20% floor (E-003)', () => {
  assert.equal(sanitize({ ...defaults }).glass.rim, '#ffffff');
  assert.equal(sanitize({ ...defaults, glass: { rim: '#F6A800' } }).glass.rim, '#F6A800');
  assert.equal(sanitize({ ...defaults, glass: { rim: 'gold' } }).glass.rim, '#ffffff');
  assert.equal(sanitize({ ...defaults, glass: { alpha: 0 } }).glass.alpha, 0.2);
  assert.equal(sanitize({ ...defaults, glass: { alpha: 0.6 } }).glass.alpha, 0.6);
});

test('warning glow acknowledgement: defaults hover + open, timer 0..24h', () => {
  assert.deepEqual(sanitize({ ...defaults }).glowAck, { hover: true, open: true, afterSec: 0 });
  assert.deepEqual(sanitize({ ...defaults, glowAck: { hover: false, open: true, afterSec: 90.4 } }).glowAck, { hover: false, open: true, afterSec: 90 });
  assert.equal(sanitize({ ...defaults, glowAck: { afterSec: 1e9 } }).glowAck.afterSec, 86400);
  assert.equal(sanitize({ ...defaults, glowAck: 'x' }).glowAck.hover, true);
});

test('idle circle and auto-hide are off unless switched on', () => {
  const pick = ({ idleCircle, autoHide }) => ({ idleCircle, autoHide });
  assert.deepEqual(pick(sanitize({ ...defaults })), { idleCircle: false, autoHide: false });
  assert.deepEqual(pick(sanitize({ ...defaults, idleCircle: true, autoHide: 'yes' })), { idleCircle: true, autoHide: false });
});
