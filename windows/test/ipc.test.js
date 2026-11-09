require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { v, check, onlyFrom, allowedExternal, SETTINGS_PATCH, PROVIDER_PATCH, LLM_NEW, LLM_PATCH } = require('../src/ipc');

// Fake Electron window: a webContents with a main frame.
const fakeWindow = () => {
  const mainFrame = { name: 'main' };
  return { webContents: { mainFrame }, isDestroyed: () => false };
};

test('the pill window cannot call Settings handlers (and the other way round)', () => {
  const island = fakeWindow();
  const settings = fakeWindow();
  const fromSettings = onlyFrom(() => settings);
  const fromIsland = onlyFrom(() => island);
  const evt = (w, frame = w.webContents.mainFrame) => ({ sender: w.webContents, senderFrame: frame });
  assert.doesNotThrow(() => fromSettings(evt(settings)));
  assert.throws(() => fromSettings(evt(island)), /unexpected window/);
  assert.throws(() => fromIsland(evt(settings)), /unexpected window/);
  assert.throws(() => fromSettings(evt(settings, { name: 'iframe' })), /unexpected window/); // sub-frame
});

test('a closed window refuses everything (its subscriptions are gone)', () => {
  assert.throws(() => onlyFrom(() => null)({ sender: {} }), /unexpected window/);
  const w = fakeWindow();
  w.isDestroyed = () => true;
  assert.throws(() => onlyFrom(() => w)({ sender: w.webContents, senderFrame: w.webContents.mainFrame }), /unexpected window/);
});

test('settings patches: known keys with valid values pass, unknown keys and bad values are refused', () => {
  const ok = { glass: { color: '#112233', alpha: 0.5, rim: '#ffffff' }, refreshSec: 30, theme: 'light', order: ['claude', 'llm:x'], onboardingStep: 2 };
  assert.equal(check(SETTINGS_PATCH, ok), ok);
  for (const bad of [
    { firstRunDone: true }, // not settable from the renderer
    { refreshSec: 0 },
    { refreshSec: '30' },
    { theme: 'system' }, // Design-full.md §3: Dark/Light only
    { glass: { color: 'red' } },
    { glass: { color: '#112233', extra: 1 } },
    { radius: 99 },
    { order: [1, 2] },
    { order: Array(201).fill('x') },
    { __proto__: { polluted: true }, refreshSec: 30 },
    null,
    [],
    'refreshSec=30',
  ]) assert.throws(() => check(SETTINGS_PATCH, bad), /invalid/, JSON.stringify(bad));
});

test('account and LLM payloads are shape-checked and length-capped', () => {
  assert.doesNotThrow(() => check(PROVIDER_PATCH, { color: '#ABCDEF', enabled: false }));
  assert.throws(() => check(PROVIDER_PATCH, { secret: 'x' }));
  assert.doesNotThrow(() => check(LLM_NEW, { name: 'Ollama', baseUrl: 'http://localhost:11434' }));
  assert.throws(() => check(LLM_NEW, { name: 'x'.repeat(101), baseUrl: 'http://x' }));
  assert.throws(() => check(LLM_NEW, { baseUrl: 'http://x', port: 8801 })); // port is chosen by the app
  assert.doesNotThrow(() => check(LLM_NEW, { name: 'Ollama', baseUrl: 'http://localhost:11434', color: '#34d399' }));
  assert.throws(() => check(LLM_NEW, { baseUrl: 'http://x', color: 'red' })); // colour from the picker: hex only
  assert.doesNotThrow(() => check(LLM_PATCH, { models: { 'qwen3:4b': { color: '#34d399' }, 'llama3.2:latest': { color: '#fb7185' } } }));
  assert.throws(() => check(LLM_PATCH, { models: { 'qwen3:4b': { color: 'red' } } }));
  assert.throws(() => check(PROVIDER_PATCH, { models: { ['x'.repeat(101)]: { color: '#000000' } } }));
  assert.throws(() => check(PROVIDER_PATCH, { models: ['qwen3:4b'] }));
  assert.throws(() => check(LLM_PATCH, { id: 'llm:other' }));
  assert.throws(() => check(v.str(4096), 'k'.repeat(4097)));
});

test('external links: exact allowlist, lookalikes refused', () => {
  assert.equal(allowedExternal('https://expoxr.com'), true);
  for (const bad of ['https://expoxr.com.evil.example', 'https://expoxr.com@evil.example', 'http://expoxr.com', 'https://evil.example/?https://expoxr.com', 'https://expoxr.com/', 'javascript:alert(1)', null, 42]) {
    assert.equal(allowedExternal(bad), false, String(bad));
  }
});
