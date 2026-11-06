// Provider registry. Each fetch() returns { ok: true, plan, windows, asOf? } or
// { ok: false, error: { code, message, retryAfterMs? } } (see provider-state.js).
//   windows: [{ label, pct|null, resetsAt?, note?, session? }]
// `session: true` marks the short (5h/daily) window used for the orbit animation + collapsed pill.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fetchClaude } = require('../claude');
const { fetchCodexAny } = require('../codex');
const { fetchOpenRouter, isLinked: orLinked } = require('./openrouter');
const { fetchCopilot, isLinked: cpLinked } = require('./copilot');
const { fetchGemini, isLinked: gmLinked } = require('./gemini');
const { fetchCursor, isLinked: cuLinked } = require('./cursor');

const home = os.homedir();

// kind: cli (official CLI login) | token (paste token) | apikey (paste key) | local (reads other app's login)
const PROVIDERS = [
  {
    id: 'claude', name: 'Claude', color: '#e8855a', kind: 'cli', cli: 'claude', loginCmd: 'claude auth login',
    // usage endpoint rate-limits hard: ~1 call / 2 min observed, community reports 5 min still limited
    installUrl: 'https://claude.com/product/claude-code', minSec: 180, tokens: true,
    isLinked: () => fs.existsSync(path.join(home, '.claude', '.credentials.json')),
    fetch: (o) => fetchClaude(o),
  },
  {
    id: 'codex', name: 'Codex', color: '#6ee7b7', kind: 'cli', cli: 'codex', loginCmd: 'codex login',
    installUrl: 'https://github.com/openai/codex', minSec: 60, tokens: true, // account usage from the cloud
    isLinked: () => fs.existsSync(path.join(home, '.codex', 'auth.json')),
    fetch: (o) => fetchCodexAny(o),
  },
  {
    id: 'copilot', name: 'GitHub Copilot', color: '#a78bfa', kind: 'token', minSec: 60, beta: true,
    help: 'Paste a GitHub token (or sign in with the GitHub CLI `gh auth login`, detected automatically).',
    placeholder: 'GitHub token (ghp_... / gho_...)',
    isLinked: cpLinked, fetch: (o) => fetchCopilot(o),
  },
  {
    id: 'cursor', name: 'Cursor', color: '#60a5fa', kind: 'local', minSec: 60, beta: true,
    help: 'Reads your existing Cursor login on this PC. Open Cursor and sign in, then Re-check.',
    isLinked: cuLinked, fetch: (o) => fetchCursor(o),
  },
  {
    id: 'gemini', name: 'Gemini CLI', color: '#38bdf8', kind: 'cli', cli: 'gemini', loginCmd: 'gemini',
    installUrl: 'https://github.com/google-gemini/gemini-cli', minSec: 60, beta: true,
    isLinked: gmLinked, fetch: (o) => fetchGemini(o),
  },
  {
    id: 'openrouter', name: 'OpenRouter', color: '#f472b6', kind: 'apikey', minSec: 60,
    help: 'Paste an OpenRouter API key to show your credit usage.',
    placeholder: 'sk-or-v1-...',
    isLinked: orLinked, fetch: (o) => fetchOpenRouter(o),
  },
];

const byId = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));

module.exports = { PROVIDERS, byId };
