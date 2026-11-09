// Ollama's own chat window: its chats never pass a proxy (the app talks to its server directly), so
// LimitLight reads the app's chat history (db.sqlite, read-only) instead. The app stores no token
// counts, so they are estimated at ~4 characters per token and always shown with "~".
// Input: user and tool messages. Output: replies and their thinking. That matches what Ollama itself
// counts with its prompt cache (only new tokens), not the whole conversation re-sent every turn.
const fs = require('fs');
const path = require('path');
const { failure } = require('../provider-state');
const { openReadOnly, walActivity } = require('../sqlite');
const { startOfToday } = require('../tokens');

const CANDIDATES = [process.env.LOCALAPPDATA, process.env.APPDATA].filter(Boolean).map((d) => path.join(d, 'Ollama', 'db.sqlite'));
const findDb = () => CANDIDATES.find((f) => fs.existsSync(f)) || null;

// go-sqlite3 writes times as "2026-11-09 18:01:32.537123456+01:00"; CURRENT_TIMESTAMP as
// "2026-11-09 17:01:32" (UTC). -> ms or NaN. Pure.
function parseTs(v) {
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(\.\d+)?\s*(Z|[+-]\d\d:?\d\d)?/.exec(String(v || ''));
  return m ? Date.parse(`${m[1]}T${m[2]}${m[3] ? m[3].slice(0, 4) : ''}${(m[4] || 'Z').replace(/^([+-]\d\d)(\d\d)$/, '$1:$2')}`) : NaN;
}

const est = (chars) => Math.ceil(chars / 4);

function fetchOllamaApp({ file = findDb(), now = Date.now() } = {}) {
  if (!file) return failure('not_linked', 'Ollama app not found - chat in it once');
  let rows;
  let model;
  try {
    const { db, done } = openReadOnly(file);
    try {
      // lengths only: message text is never read into LimitLight
      rows = db.prepare("SELECT chat_id AS chat, role, length(content) + length(thinking) AS n, model_name AS model, created_at AS at FROM messages WHERE role IN ('user', 'assistant', 'tool') ORDER BY chat_id, id").all();
      model = (db.prepare("SELECT model_name AS m FROM messages WHERE model_name IS NOT NULL AND model_name != '' ORDER BY id DESC LIMIT 1").get() || {}).m || null;
    } finally {
      db.close();
      done();
    }
  } catch (e) {
    return failure('invalid_response', `Unreadable Ollama chat history (${e.code || e.message})`);
  }
  const t0 = startOfToday(now);
  const zero = () => ({ todayIn: 0, todayOut: 0, totalIn: 0, totalOut: 0 });
  const all = zero();
  const per = {}; // model -> counters, so each model can be tracked on its own
  const count = (c, r, k) => {
    const n = est(r.n || 0);
    c['total' + k] += n;
    if (parseTs(r.at) >= t0) c['today' + k] += n;
  };
  // Prompts carry no model: they go to the model of the reply that follows them in the same chat.
  let chat = null;
  let waiting = [];
  for (const r of rows) {
    if (r.chat !== chat) [chat, waiting] = [r.chat, []];
    const k = r.role === 'assistant' ? 'Out' : 'In';
    count(all, r, k);
    if (k === 'In') {
      waiting.push(r);
      continue;
    }
    const m = (per[r.model || 'unknown'] ||= zero());
    for (const w of waiting) count(m, w, 'In');
    waiting = [];
    count(m, r, 'Out');
  }
  const done = (c) => ({ ...c, today: c.todayIn + c.todayOut, total: c.totalIn + c.totalOut, todayEst: true, totalEst: true });
  return {
    ok: true,
    plan: model,
    windows: [],
    counters: done(all),
    models: Object.fromEntries(Object.entries(per).map(([k, c]) => [k, done(c)])),
    asOf: now,
  };
}

module.exports = {
  fetchOllamaApp,
  parseTs,
  lastActivity: () => walActivity([findDb()].filter(Boolean)),
  isLinked: () => !!findDb(),
};
