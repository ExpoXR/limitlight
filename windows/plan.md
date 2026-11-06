# LimitLight Improvement Implementation Plan

## 1. Goal

Turn current LimitLight 1.4.0 MVP into reliable, secure, accessible, testable Windows product without losing lightweight floating-pill experience.

Primary outcomes:

- Usage values remain correct across refreshes, failures, resets, and day boundaries.
- Stale or failed data never appears current.
- Local LLM proxy handles untrusted traffic and upstream failures safely.
- Pill works with any supported provider/LLM count and common Windows display layouts.
- Settings and onboarding remain understandable, keyboard-accessible, and recoverable.
- Automated tests and CI protect provider adapters, persistence, proxy behavior, and packaging.
- Installer becomes trustworthy, upgradable, and supportable.

## 2. Delivery principles

- Preserve existing settings and `llm-usage.json` formats unless migration exists.
- Keep each phase shippable. Avoid large rewrite.
- Add behavior tests before changing parsing, polling, or persistence.
- Treat provider endpoints and response shapes as unstable external inputs.
- Keep secrets out of logs, renderer state, errors, test fixtures, and crash reports.
- Use explicit state models instead of inferring state from booleans.
- Keep pill fast: no network, filesystem scan, or large parsing work in renderer.
- Keep unsupported beta providers isolated; one failure must not affect others.

## 3. Proposed delivery order

1. Baseline and test harness
2. Provider state model and stale-data fix
3. Polling coordinator and refresh behavior
4. Token accounting correctness
5. Atomic persistence and bounded logging
6. Local LLM proxy hardening
7. Onboarding and settings UX
8. Responsive pill and accessibility
9. Main-process architecture and IPC isolation
10. Release, signing, updating, and observability

Phases 1-5 form reliability release. Phases 6-8 form product-quality release. Phases 9-10 form maintainability and distribution release.

---

## 4. Phase 1 — Baseline and test harness

### Purpose

Create safety net before behavior changes.

### Work

#### 4.1 Add development tooling

Update `package.json` with:

- `test`: Node built-in test runner (`node --test`).
- `test:watch`: watch mode.
- `lint`: ESLint for main, preload, renderer, and tests.
- `format:check`: Prettier verification.
- `check`: syntax, lint, and tests.
- `smoke`: headless or debug-mode Electron startup check.
- `pack`: unpacked application build for packaging validation.

Prefer Node test runner to avoid heavy test dependency. Add ESLint and Prettier only.

#### 4.2 Create test structure

Add:

```text
test/
  backoff.test.js
  settings.test.js
  provider-normalization.test.js
  claude-provider.test.js
  codex-provider.test.js
  token-accounting.test.js
  polling.test.js
  llm-parser.test.js
  llm-proxy.test.js
  fixtures/
    claude/
    codex/
    providers/
```

Extract pure functions where Electron globals currently prevent direct imports. Use dependency injection for clock, filesystem paths, fetch, and app paths.

#### 4.3 Capture current behavior

Add characterization tests for:

- Backoff sequence: 60s, 120s, 240s, 300s cap.
- `Retry-After` handling and one-hour cap.
- Provider legacy-to-normalized conversion.
- Settings sanitization and defaults.
- Existing Claude and Codex token calculations.
- LLM parser: OpenAI JSON, OpenAI SSE, Anthropic events, Ollama stream, malformed lines, no-usage estimation.
- Port allocation and proxy cancellation.

#### 4.4 Add test-only boundaries

- No test reads real `~/.claude`, `~/.codex`, Cursor DB, registry, or `%APPDATA%`.
- No test performs real provider network calls.
- Use temporary directories and mock HTTP servers.
- Verify fixture files contain synthetic IDs, tokens, and API keys.

### Acceptance criteria

- `npm run check` passes from clean checkout.
- Tests run without Electron UI or internet.
- Existing runtime behavior unchanged.
- CI-ready command completes with nonzero exit on failure.

---

## 5. Phase 2 — Explicit provider state and stale-data correctness

### Problem

Current stale result spreads last successful object, retaining `ok: true`. Renderer therefore dims stale rows but may hide error. Accounts view can report healthy link while refresh failed.

### State model

Replace inferred `ok/stale/error` combination with explicit status:

```js
{
  status: 'loading' | 'current' | 'stale' | 'error' | 'unlinked',
  data: {
    plan,
    windows,
    tokens
  } | null,
  error: null | {
    code,
    message,
    retryAt
  },
  fetchedAt: number | null,
  dataAt: number | null
}
```

Meanings:

- `loading`: linked, first request pending, no data.
- `current`: latest request succeeded.
- `stale`: latest request failed, previous valid data retained.
- `error`: request failed, no valid data available.
- `unlinked`: credentials/login absent.

### Work

#### 5.1 Normalize adapter output

Provider adapters return result-only contract:

```js
{
  ok: true,
  plan,
  windows,
  asOf
}
```

or:

```js
{
  ok: false,
  error: {
    code: 'offline' | 'unauthorized' | 'rate_limited' | 'invalid_response' | 'unknown',
    message,
    retryAfterMs
  }
}
```

Keep adapter wording out of UI where possible. UI maps stable codes to user messages.

#### 5.2 Build state centrally

Add `src/provider-state.js` containing pure transitions:

- `initialState(linked)`
- `startRefresh(previous, now)`
- `refreshSucceeded(previous, result, now)`
- `refreshFailed(previous, error, now)`
- `unlink(previous)`

`main.js` stores complete provider state instead of separate `results`, `lastGood`, and `linkedMap` maps.

#### 5.3 Update renderer

In `renderer/app.js`:

- Render status directly.
- Show stale reason in header.
- Show `Updated 4m ago` for stale data.
- Keep last values visible but visually distinct.
- Never apply warning/critical threshold from absent/error-only data.
- Add accessible text marker, not color alone: `Stale`, `Error`, `Loading`.

In `renderer/settings.js`:

- Distinguish login problem from temporary provider problem.
- `unauthorized` -> sign-in action.
- `offline`, `rate_limited`, `invalid_response` -> linked but temporarily unavailable.
- Show next retry time for rate limit.

#### 5.4 Maintain compatibility

Provider adapters may migrate one at a time through compatibility converter. Remove converter after all adapters use structured errors.

### Tests

- First refresh fails -> `error`, no cached data.
- Success then offline -> `stale`, cached data and error both present.
- Success after stale -> `current`, error cleared.
- Unauthorized after success -> stale data plus attention state.
- Unlink -> cached data removed.
- Rate limit -> retry timestamp shown.
- Stale data does not trigger false active animation.

### Acceptance criteria

- No stale result carries ambiguous healthy state.
- Pill always shows data age when stale.
- Accounts page never asks user to re-login for simple offline/rate-limit failure.
- Status mapping covered by unit tests.

---

## 6. Phase 3 — Polling coordinator and refresh behavior

### Problem

Startup refresh, manual refresh, account re-check, secret update, and timer can overlap. Slow older request may overwrite newer response.

### Design

Create `src/poller.js` with one controller per provider:

```js
{
  inFlight,
  generation,
  timer,
  nextPollAt,
  lastStartedAt,
  lastFinishedAt
}
```

### Work

#### 6.1 Serialize provider polling

- At most one request per provider.
- Repeated refresh while in flight sets `refreshQueued = true`.
- When current request finishes, run one queued refresh, not one per click.
- Generation ID prevents superseded results from committing.
- Use `AbortController` when account changes, app quits, or provider becomes unlinked.

#### 6.2 Replace interval scheduling

Use recursive `setTimeout` per provider:

- Schedule next poll after request completes.
- Apply provider minimum interval.
- Apply backoff `retryAt` exactly.
- Add small random jitter to avoid all network providers firing together.
- Reschedule immediately when refresh setting changes.
- Keep Codex/local reads independent from network-provider floors.

#### 6.3 Define refresh commands

- `Refresh now`: refresh enabled linked providers and token totals.
- `Re-check status`: refresh link detection, then provider data.
- Secret update: cancel old provider request, validate new secret through provider fetch.
- Manual refresh bypasses normal interval, but respects active rate-limit backoff unless user explicitly retries after warning.

#### 6.4 Add refresh feedback

State includes:

- global `refreshing` boolean.
- `lastRefreshCompletedAt`.
- per-provider `loading` state only when no cached data; cached data stays visible during refresh.

Tray and settings show refresh progress. Disable repeated `Re-check` click while active.

#### 6.5 Handle sleep/resume and connectivity

- Listen for Electron `powerMonitor` resume.
- On resume, invalidate elapsed timers and refresh once.
- Do not burst multiple missed interval calls.
- Optional network-status signal from renderer may prompt retry, but main process remains authority.

### Tests

- Five simultaneous refresh requests produce one active call plus one queued call.
- Old generation cannot overwrite new generation.
- Backoff schedules exact next attempt.
- Setting change reschedules timers.
- Resume creates one refresh.
- App shutdown aborts fetches cleanly.

### Acceptance criteria

- One in-flight request maximum per provider.
- No response ordering race.
- Manual refresh gives visible feedback.
- Rate-limited provider never receives accidental extra requests.

---

## 7. Phase 4 — Token accounting correctness

### Problem areas

- Codex “today” uses file modification date, not event timestamp.
- Codex session total can cross midnight or reset.
- Claude cached-input fields may be incomplete depending on log format.
- Large histories cause repeated filesystem work and unbounded caches.
- Tail-only parsing can miss required baseline events.

### Design

Create common token ledger entry:

```js
{
  source: 'claude' | 'codex' | 'llm:<id>',
  eventId,
  timestamp,
  input,
  output,
  cachedInput,
  cacheCreationInput,
  estimated
}
```

Aggregates derive from timestamped entries, not file timestamps.

### Work

#### 7.1 Claude parser

- Extract parser into pure function.
- Support known fields: `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`.
- Decide product meaning:
  - “Processed tokens”: include cache reads.
  - “New tokens”: exclude cache reads.
- Label chosen metric clearly. Prefer processed usage for activity, with breakdown available in settings.
- Deduplicate by stable message/request ID plus timestamp fallback.
- Skip malformed and negative values.

#### 7.2 Codex parser

- Parse every relevant `token_count`/usage event with timestamp.
- Convert cumulative session totals to nonnegative deltas.
- When cumulative total decreases, treat as reset and establish new baseline.
- Attribute each delta to event timestamp and local day.
- Handle files that start mid-session by using first observed total carefully:
  - Include first total in weekly/global total only when session start lies inside window.
  - Mark uncertain baseline if history truncated.
- Stop relying on file modification time for daily attribution.

#### 7.3 Incremental indexing

Per file cache stores:

```js
{
  size,
  mtimeMs,
  offset,
  trailingPartialLine,
  entries,
  lastCumulativeTotal
}
```

- Append-only file: read from previous offset.
- Truncated/replaced file: rebuild file index.
- Remove cache entries for deleted files.
- Prune events older than retention window plus one-day safety margin.

#### 7.4 Define time behavior

- “Today” follows local timezone.
- Recalculate day key after midnight without restart.
- DST change must not double or omit events.
- Weekly means rolling seven days unless UI explicitly says calendar week.

#### 7.5 LLM proxy counters

- Preserve daily timestamped buckets.
- Track estimated and exact counts separately instead of permanent single `est` flag.
- Reset affects selected LLM only.
- Add export format before destructive schema migration.

### Tests

- Session crossing midnight.
- DST forward/backward days.
- Cumulative counter reset.
- Duplicate messages.
- Truncated file.
- Partial final JSONL line.
- Cached-input variants.
- Negative or malformed counts.
- Old file modified today without new token event.
- App running through midnight.

### Acceptance criteria

- Daily totals derive from event timestamps.
- Re-running calculation is idempotent.
- App restart produces same totals.
- Incremental update avoids full rescans for unchanged files.
- UI distinguishes exact and estimated values.

---

## 8. Phase 5 — Atomic persistence and bounded logging

### Work

#### 8.1 Shared atomic JSON writer

Add `src/storage.js`:

- Ensure parent directory exists.
- Serialize JSON.
- Write sibling temporary file.
- Flush/close.
- Rename over target.
- Keep one backup for recovery.
- Restore backup when primary JSON is corrupt.
- Log failure without including stored content.

Use for:

- `settings.json`
- `secrets.json`
- `llm-usage.json`

#### 8.2 Schema versions and migration

Add `schemaVersion` to each persisted file.

- Migration functions remain pure and sequential.
- Never silently discard whole file because one row is invalid.
- Sanitize each provider/LLM entry independently.
- Preserve unknown future fields only when intentional.
- Generate LLM IDs with `crypto.randomUUID()`.

#### 8.3 Secret store behavior

- Atomic encrypted blob writes.
- File permissions restricted where Windows permits.
- Corrupt or undecryptable secret reported as “re-link required.”
- Never return decrypted secret to renderer.
- Never log key length, prefix, headers, or credential paths containing usernames.

#### 8.4 Log rotation

Implement deterministic rotation:

```text
limitlight.log
limitlight.1.log
limitlight.2.log
limitlight.3.log
```

- Rotate before append when size exceeds limit.
- Delete oldest first.
- Replace destination safely.
- Cap file count and total bytes.
- Add levels: debug, info, warn, error.
- Disable high-volume `push` logs in packaged builds unless diagnostic mode enabled.
- Redact authorization headers, cookies, tokens, API keys, and user paths.

#### 8.5 Recovery UX

- If settings recovery occurs, show nonblocking notification in Settings.
- Provide “Open log folder” and “Copy diagnostics” actions.
- Diagnostics include version, provider status codes, display configuration, and proxy status; never secrets or request bodies.

### Tests

- Interrupted write leaves readable old or new file.
- Corrupt primary restores backup.
- Invalid one-entry data does not delete valid entries.
- Existing rotated log files do not stop rotation.
- Redaction catches bearer tokens, cookies, `sk-*`, `ghp_*`, and home directory.

### Acceptance criteria

- Persistence survives simulated interruption/corruption.
- Log storage remains bounded.
- Diagnostic output contains no credential material.

---

## 9. Phase 6 — Local LLM proxy hardening

### Threat model

Proxy listens on loopback, but local processes and browser-origin requests can reach loopback. Upstream may be slow, malicious, malformed, or unavailable. User may configure remote paid API endpoint. Proxy must not expose secrets, become open relay, loop into itself, or consume unbounded memory.

### Work

#### 9.1 Strict target validation

- Parse with `new URL()`.
- Allow only `http:` and `https:`.
- Reject embedded username/password.
- Reject fragments.
- Normalize trailing slash and path joining.
- Resolve host before saving when needed.
- Warn before remote/non-loopback upstream; local targets remain default recommendation.
- Reject target resolving to own proxy port or another LimitLight proxy port unless explicit supported chaining exists.

#### 9.2 Local client authorization

Choose one documented model:

Option A, recommended:

- Generate random per-LLM bearer token.
- Require `Authorization: Bearer <local-token>` or dedicated `X-LimitLight-Token` header.
- Show copyable endpoint and token setup instructions.
- Store token encrypted.

Option B, compatibility mode:

- No local token, but show explicit warning.
- Reject browser-origin traffic through `Origin`/`Sec-Fetch-Site` policy.
- Allow user to opt into protected mode.

Test target clients before making protected mode default; Ollama/OpenAI-compatible clients vary in custom-header support.

#### 9.3 HTTP correctness

- Strip hop-by-hop headers: `connection`, `keep-alive`, `proxy-authenticate`, `proxy-authorization`, `te`, `trailer`, `transfer-encoding`, `upgrade`.
- Recompute `host`.
- Preserve status and safe end-to-end headers.
- Handle HEAD and empty responses.
- Define redirect behavior; recommended: pass redirects through, do not follow automatically.
- Explicitly report unsupported WebSocket upgrades.

#### 9.4 Resource limits

- Connection timeout.
- Upstream headers timeout.
- Idle streaming timeout configurable for long generations.
- Maximum request size with clear `413` response.
- Maximum buffered JSON parse size.
- Maximum SSE line size.
- Maximum concurrent requests per proxy.
- Global concurrency cap.
- Reject new work gracefully during shutdown.

#### 9.5 Streaming and cancellation

- Respect `res.write()` backpressure: pause upstream until `drain`.
- Use pipeline-style cleanup.
- Abort upstream exactly once on client disconnect.
- Count usage parsed before cancellation.
- Avoid double-finish and negative in-flight counts.
- Track request lifecycle with stable ID, but never log body or auth headers.

#### 9.6 Parser accuracy

- Build format-specific parser adapters.
- OpenAI: response `usage`, streaming usage chunk.
- Anthropic: `message_start`, `message_delta`, usage updates.
- Ollama: final `prompt_eval_count` and `eval_count`.
- Unknown format: estimate from request/response text only within memory cap.
- Replace “one chunk = one token” output estimate with documented tokenizer approximation or byte/character approximation.
- Keep exact and estimated counters separate.

#### 9.7 Proxy health UX

Settings shows:

- Listening status.
- Bound address and port.
- Upstream address.
- Last successful request time.
- Active request count.
- Clear error category.
- Test connection button.
- Copy endpoint button.

### Tests

- Slowloris request.
- Oversized body.
- Hanging upstream.
- Client cancellation.
- Backpressure.
- Malformed chunk/SSE.
- Self-loop configuration.
- Browser-origin request.
- Concurrent request cap.
- Upstream 4xx/5xx passthrough.
- Authorization and cookie redaction.

### Acceptance criteria

- Proxy cannot target itself.
- Memory use remains bounded under malformed input.
- Disconnect stops upstream generation.
- Exact usage remains exact; estimates clearly marked.
- Security behavior documented in app and README.

---

## 10. Phase 7 — Onboarding and settings UX

### Work

#### 10.1 Explicit onboarding flow

Replace implicit first settings opening with onboarding state:

1. Welcome and product explanation.
2. Display selection with live preview.
3. Detected accounts and optional linking.
4. Appearance choice.
5. Finish summary.

Rules:

- `firstRunDone` set only by Finish.
- Native X means “continue later,” but avoid reopening forever without explanation.
- Store `onboardingDismissedAt` or explicit `onboardingState`.
- Tray offers “Continue setup.”
- Existing upgraded users skip completed steps.

#### 10.2 Settings save behavior

- Show `Saved` feedback for automatic changes.
- Show validation next to invalid fields.
- Disable action while request is active.
- Preserve typed values during periodic refresh.
- Do not rebuild account/LLM DOM while user edits.
- Use optimistic update only where rollback exists.

#### 10.3 Destructive actions

Require confirmation for:

- Remove LLM and its stored counters.
- Reset counters.
- Clear all local usage history.

Unlink confirmation explains what changes and what remains. Prefer recoverable soft removal or short undo window for LLM configuration.

#### 10.4 Account states

Show separate badges:

- Linked
- Needs sign-in
- Offline
- Rate limited
- Beta provider unavailable
- Disabled

Add provider-specific help and last successful refresh. Keep beta endpoint warning concise.

#### 10.5 Refresh settings

- Explain per-provider effective interval.
- If global value is 5 seconds, display Claude effective value as 60 seconds.
- Show next scheduled refresh.
- Add “Refresh now” beside status.

#### 10.6 LLM setup

- Validate endpoint before saving or allow “Save anyway” after clear failure.
- Detect common Ollama, LM Studio, and llama.cpp endpoints locally.
- Show client configuration examples.
- Add test request that avoids paid generation where possible; otherwise use health/model endpoint.

### Acceptance criteria

- Setup completion behavior remains predictable after X, Finish, restart, and upgrade.
- Every async action has loading, success, and failure states.
- Destructive counter actions need explicit confirmation.
- User can diagnose account/proxy state without opening log.

---

## 11. Phase 8 — Responsive pill and accessibility

### Work

#### 11.1 Dynamic layout contract

Renderer measures collapsed and expanded content, then sends desired dimensions to main process:

```js
window.island.resize({ width, height, mode })
```

Main process:

- Validates numeric bounds.
- Caps size to target display work area.
- Keeps pill horizontally centered.
- Applies DPI-safe bounds.
- Debounces resize events.

Renderer:

- Use responsive grid based on available width.
- Maximum three columns.
- Add vertical scroll or pagination when content exceeds screen-safe height.
- Handle long provider names, plans, errors, and reset notes.
- Preserve expansion animation without clipping.

#### 11.2 Collapsed density

For many providers:

- Keep configurable maximum visible items.
- Show highest-risk or user-ordered providers first.
- Add `+N` overflow indicator.
- Let user reorder providers in Settings.
- Avoid width exceeding host display.

#### 11.3 Warning semantics

- Color plus icon/text.
- Threshold labels: normal, nearing limit, critical.
- Optional user-defined thresholds.
- Do not pulse indefinitely when Windows reduced motion enabled.
- Critical animation stops after acknowledgement or uses subtle static treatment under reduced motion.

#### 11.4 Keyboard and screen-reader support

Settings:

- Proper `label for` associations.
- ARIA live regions for async status.
- Visible `:focus-visible` styles.
- Logical tab order.
- Escape closes dialogs, not whole settings unexpectedly.
- Arrow-key navigation for tabs where appropriate.

Pill:

- Global shortcut remains primary keyboard entry.
- When pinned by shortcut, allow focusable expanded window or expose accessible summary through tray/settings.
- Add tooltip/accessible name for status icons.

#### 11.5 Windows display scenarios

Test:

- 100%, 125%, 150%, 200% scaling.
- Mixed-DPI multi-monitor setup.
- Negative monitor coordinates.
- Taskbar top/side placement.
- Display disconnect/reconnect.
- Full-screen app and virtual desktops.
- 1366×768 minimum target.

### Acceptance criteria

- Ten or more entries remain reachable without clipping.
- Pill stays inside selected display work area.
- Reduced-motion preference honored.
- Settings fully operable by keyboard.
- Warning state understandable without color.

---

## 12. Phase 9 — Main-process architecture and IPC isolation

### Target structure

```text
src/
  app-lifecycle.js
  windows/
    island-window.js
    settings-window.js
  tray.js
  ipc/
    island-ipc.js
    settings-ipc.js
    validation.js
  polling/
    coordinator.js
    provider-state.js
  providers/
  storage/
    json-store.js
    settings-store.js
    secret-store.js
    usage-store.js
  proxy/
    server.js
    parser.js
    validation.js
```

Keep `main.js` as composition root only.

### Work

#### 12.1 Separate preloads

Create:

- `preload-island.js`: usage events, appearance, interaction, pin state, bounded resize.
- `preload-settings.js`: settings/account/LLM actions.

Island must not receive secret mutation, account connection, external-link, or LLM deletion APIs.

#### 12.2 Validate IPC

- Validate sender WebContents belongs to expected window.
- Validate every payload with small schema library or hand-written validators.
- Reject unknown keys.
- Validate IDs against registry/current settings.
- Clamp numeric dimensions and intervals.
- Return structured errors; renderer never receives raw internal exception stack.

#### 12.3 Lock navigation

For both windows:

- Deny `will-navigate` away from local file.
- Deny `window.open` by default.
- Keep external URL opening in explicit main-process allowlist.
- Keep `contextIsolation: true`, `nodeIntegration: false`, sandbox enabled where compatible.
- Tighten CSP with explicit `script-src 'self'`, `connect-src 'none'` for renderer pages.

#### 12.4 Isolate domain services

- Provider service owns provider states and polling.
- Window layer subscribes to state snapshots.
- Settings store emits change events.
- Tray derives menu from state; no direct global-map mutation.
- Proxy service exposes status and lifecycle methods.

#### 12.5 Remove hidden globals

Replace broad module globals with service instances created after `app.whenReady()`. Pass clock, fetch, paths, log, and Electron adapters explicitly for tests.

### Tests

- Island sender cannot call settings mutation handlers.
- Unknown IPC fields rejected.
- Navigation and popup attempts denied.
- External URL allowlist rejects lookalike domains.
- Window destruction cancels subscriptions.

### Acceptance criteria

- `main.js` mostly wires services and lifecycle.
- Each window receives least-privilege preload API.
- All mutation IPC validates sender and payload.
- No behavior regression in tray, shortcut, display, or settings.

---

## 13. Phase 10 — Release quality, signing, updates, and observability

### Work

#### 13.1 Continuous integration

Windows CI pipeline:

1. Install locked dependencies with `npm ci`.
2. Run `npm run check`.
3. Run proxy integration tests.
4. Build unpacked app.
5. Launch smoke test with mock provider state.
6. Capture pill/settings screenshots for artifact inspection.
7. Build NSIS installer.
8. Verify artifact name, version, icon, executable metadata, and signature.

#### 13.2 Packaging tests

Automate or document matrix:

- Fresh install.
- Upgrade from previous LimitLight.
- Migration from Usage Island.
- Install without admin rights.
- Uninstall with data retained.
- Reinstall with existing settings.
- Autostart enabled/disabled.
- Single-instance behavior.
- Paths containing spaces/non-ASCII characters.

#### 13.3 Code signing

- Obtain Windows code-signing certificate.
- Keep certificate/key in CI secret store or hardware-backed signing service.
- Sign executable and installer.
- Timestamp signature.
- Verify signature during CI before publishing.
- Document certificate rotation.

#### 13.4 Update strategy

Decide explicit model:

- Manual check/download for first signed release, or
- Signed automatic updates with staged rollout.

Requirements:

- HTTPS metadata.
- Signature verification.
- Release channel support (`stable`, optional `beta`).
- Rollback path.
- Migration test for every settings schema change.
- User-controlled update behavior.

#### 13.5 Privacy and compatibility documentation

Document:

- Files read from each provider.
- Network endpoint used by each provider.
- Data stored locally.
- Secret encryption behavior.
- LLM proxy traffic path.
- Beta/unofficial provider risk.
- Log contents and diagnostic export.
- Removal/data-retention behavior.

Add provider compatibility table with last-tested date and known limitations.

#### 13.6 Observability

Default local-only diagnostics:

- App version/build.
- Startup duration.
- Provider refresh duration and stable error code.
- Proxy health/status.
- Renderer crash/load failure.
- Migration result.

No telemetry by default. If optional telemetry ever added, require explicit opt-in, publish event schema, minimize fields, and never collect prompts, response bodies, tokens, keys, cookies, filenames, or account IDs.

### Acceptance criteria

- CI produces tested installer from tagged commit.
- Installer and executable signed.
- Upgrade preserves settings and counters.
- Update path verifies signed artifacts.
- Privacy documentation matches actual code behavior.

---

## 14. Cross-phase test matrix

### Provider behavior

- Linked, unlinked, expired login.
- Offline and DNS failure.
- 401/403, 404, 429 with seconds/date `Retry-After`, 5xx.
- Slow response and malformed JSON.
- Provider response shape changes.
- Success after stale/error.

### Data behavior

- Empty history.
- Large history.
- Midnight and DST transitions.
- Corrupt/truncated files.
- Concurrent writes by CLI.
- Account unlink/relink.
- App crash during save.

### UI behavior

- Zero providers.
- One provider.
- Six providers.
- Ten-plus providers/LLMs.
- Long translated-like strings.
- High contrast and reduced motion.
- Mixed DPI and monitor removal.

### Proxy behavior

- OpenAI JSON and SSE.
- Anthropic streaming.
- Ollama streaming.
- Client cancellation.
- Upstream cancellation/error.
- Concurrency and size limits.
- Self-loop and unsafe URL.

### Lifecycle behavior

- First run.
- Second instance.
- Sleep/resume.
- Windows login startup.
- Quit during refresh/proxy request.
- Renderer crash and recreation.

---

## 15. Suggested pull-request sequence

Keep reviews small and rollback easy:

1. `test: add baseline unit and fixture harness`
2. `refactor: introduce explicit provider state model`
3. `fix: show stale reason and data age`
4. `refactor: serialize provider polling`
5. `fix: calculate token totals from event timestamps`
6. `fix: make JSON persistence atomic`
7. `fix: bound and redact logs`
8. `security: validate and limit LLM proxy traffic`
9. `fix: add proxy backpressure and cancellation tests`
10. `feat: add explicit onboarding flow`
11. `feat: make pill layout responsive`
12. `a11y: add reduced motion and keyboard support`
13. `refactor: split main process and preloads`
14. `build: add Windows CI and packaging smoke tests`
15. `release: add signing and update workflow`

Each PR should include:

- User-visible behavior summary.
- Risk and rollback note.
- Tests added/updated.
- Manual Windows verification steps.
- Screenshot for UI change.
- Persistence migration note when applicable.

---

## 16. Release milestones

### Milestone A — Reliability release

Includes phases 1-5.

Exit conditions:

- Explicit provider states.
- No overlapping provider refresh.
- Correct timestamp-based daily totals.
- Atomic settings/usage writes.
- Bounded redacted logs.
- Automated unit tests and CI check.

### Milestone B — Product-quality release

Includes phases 6-8.

Exit conditions:

- Hardened proxy.
- Predictable onboarding.
- Responsive scalable pill.
- Keyboard and reduced-motion support.
- Clear account/proxy diagnostics.

### Milestone C — Production distribution release

Includes phases 9-10.

Exit conditions:

- Split/testable main architecture.
- Least-privilege IPC.
- Signed installer.
- Verified upgrade/update path.
- Full packaging matrix passed.
- Privacy and compatibility docs published.

---

## 17. Definition of done

Improvement program complete when:

- All automated checks pass from clean checkout.
- No known stale/current ambiguity remains.
- Token totals remain stable across restart and accurate across midnight.
- Provider refresh cannot race or hammer rate-limited endpoints.
- Persistence survives interrupted writes.
- Logs stay bounded and redact credentials.
- Proxy has validated targets, resource limits, correct cancellation, and tested streaming.
- Ten-plus entries remain usable on minimum supported display.
- Settings work by keyboard and honor reduced motion.
- Island and settings use separate validated IPC surfaces.
- Fresh install, upgrade, migration, autostart, sleep/resume, and uninstall scenarios pass.
- Published Windows artifacts are signed and reproducible from tagged source.

## 18. First implementation sprint

Recommended first sprint scope:

1. Add Node test harness and fixtures.
2. Add explicit provider state module.
3. Fix stale messaging and show data age.
4. Add polling serialization.
5. Fix log rotation.
6. Add tests for all five changes.

This sprint removes highest user-trust risks without touching proxy protocol, persisted usage schema, or major UI layout.
