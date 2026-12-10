// Provider registry. Each fetch() returns { ok: true, plan, windows, asOf? } or
// { ok: false, error: { code, message, retryAfterMs? } } (see provider-state.js).
//   windows: [{ label, pct|null, resetsAt?, note?, session? }]
// `session: true` marks the short (5h/daily) window used for the orbit animation + collapsed pill.
const { fetchClaude, CRED: CLAUDE_CRED, claudeHome } = require('../claude');
const { fetchCodexAny, AUTH: CODEX_AUTH, codexHome } = require('../codex');
const { fetchOpenRouter, isLinked: orLinked } = require('./openrouter');
const { fetchCopilot, isLinked: cpLinked } = require('./copilot');
const { fetchGemini, isLinked: gmLinked, CRED: GEMINI_CRED } = require('./gemini');
const { fetchCursor, isLinked: cuLinked } = require('./cursor');
const { fetchHermes, isLinked: heLinked } = require('./hermes');
const { fetchOllamaApp, isLinked: olLinked } = require('./ollama-app');

// kind: cli (official CLI login) | token (paste token) | apikey (paste key) | local (reads other app's login)
// local: true = AI app on this PC (shown under Settings > LLMs, not Accounts); it may still use cloud models
// cli providers: credFile is watched so a finished sign-in shows up without "Re-check"; loginHint is
// shown when the sign-in terminal opens.
const PASTE_HINT = 'Finish the sign-in in your browser. If the terminal asks for a code, paste it with Ctrl+V (Windows Terminal) or a right-click (classic console).';
const PROVIDERS = [
  {
    id: 'claude', name: 'Claude', color: '#e8855a', kind: 'cli', cli: 'claude', loginArgs: 'auth login',
    // usage endpoint rate-limits hard: ~1 call / 2 min observed, community reports 5 min still limited
    installUrl: 'https://claude.com/product/claude-code', minSec: 180, tokens: true,
    credFile: CLAUDE_CRED, loginHint: PASTE_HINT,
    help: 'Reads the Claude Code login (~/.claude). No CLI? Link uses the Claude Code the Claude desktop app ships. A login made inside WSL is read while that distro is running.',
    // a login in the Windows profile or a running WSL distro; Claude needs .credentials.json (the
    // usage endpoint has no log fallback), so logs alone never count
    isLinked: async () => !!(await claudeHome()),
    fetch: (o) => fetchClaude(o),
  },
  {
    id: 'codex', name: 'Codex', color: '#6ee7b7', kind: 'cli', cli: 'codex', loginArgs: 'login',
    installUrl: 'https://github.com/openai/codex', minSec: 60, tokens: true, // account usage from the cloud
    credFile: CODEX_AUTH, loginHint: PASTE_HINT,
    // a ChatGPT login (auth.json) or just session logs, in the Windows profile or a running WSL
    // distro; logs alone cover a keyring/auto store or an API-key login via the local fallback
    isLinked: async () => !!(await codexHome()),
    fetch: (o) => fetchCodexAny(o),
  },
  {
    id: 'copilot', name: 'GitHub Copilot', color: '#a78bfa', kind: 'token', minSec: 60, beta: true,
    help: 'Paste a GitHub token (or sign in with the GitHub CLI `gh auth login`, detected automatically).',
    placeholder: 'GitHub token (ghp_... / gho_...)',
    keyPattern: /^(gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/, keyHint: 'Not a GitHub token. It starts with ghp_, gho_, ghu_ or github_pat_.',
    isLinked: cpLinked, fetch: (o) => fetchCopilot(o),
  },
  {
    id: 'cursor', name: 'Cursor', color: '#60a5fa', kind: 'local', minSec: 60, beta: true,
    help: 'Reads your existing Cursor login on this PC. Open Cursor and sign in, then Re-check.',
    isLinked: cuLinked, fetch: (o) => fetchCursor(o),
  },
  {
    id: 'gemini', name: 'Gemini CLI', color: '#38bdf8', kind: 'cli', cli: 'gemini', loginArgs: '',
    installUrl: 'https://github.com/google-gemini/gemini-cli', minSec: 60, beta: true,
    credFile: GEMINI_CRED, loginHint: 'In the terminal choose "Login with Google" and finish in your browser, then type /quit.',
    isLinked: gmLinked, fetch: (o) => fetchGemini(o),
  },
  {
    // local token counter, not a quota: shown like an own LLM (counters instead of windows)
    id: 'hermes', name: 'Hermes Agent', color: '#a3e635', kind: 'local', local: true, minSec: 30, beta: true, perModel: true,
    help: 'Read from Hermes Agent\'s own session history on this PC (Windows or a running WSL), with every model it uses, local or cloud. Run hermes once, then Detect.',
    isLinked: heLinked, fetch: () => fetchHermes(),
  },
  {
    // Ollama's own chat window bypasses every proxy: estimated from its chat history (counters, "~")
    id: 'ollama', name: 'Ollama app', color: '#e5e5ef', kind: 'local', local: true, minSec: 30, beta: true, perModel: true,
    help: 'Chats in Ollama\'s own window, estimated from its chat history (about 4 characters per token, shown with ~). Other programs that use Ollama: add Ollama under Servers below.',
    isLinked: olLinked, fetch: () => fetchOllamaApp(),
  },
  {
    id: 'openrouter', name: 'OpenRouter', color: '#f472b6', kind: 'apikey', minSec: 60,
    help: 'Paste an OpenRouter API key to show your credit usage.',
    placeholder: 'sk-or-v1-...',
    keyPattern: /^sk-or-v1-[A-Za-z0-9]{20,200}$/, keyHint: 'Not an OpenRouter key. It starts with sk-or-v1-.',
    isLinked: orLinked, fetch: (o) => fetchOpenRouter(o),
  },
];

const byId = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));

module.exports = { PROVIDERS, byId };
