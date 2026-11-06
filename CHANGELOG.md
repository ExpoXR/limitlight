# Changelog

All notable changes to LimitLight are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) per platform (`windows-vX.Y.Z`,
`android-vX.Y.Z`).

## [Unreleased]

- Monorepo created for the Windows app (`windows/`), the Android phone app (`android/`) and the
  Wear OS companion (`wearos/`). See `PLAN.md` for the roadmap.
- LimitLight is registered in the ExpoXR design system as product `limitlight` (signature amber
  `#f6a800`, accent indigo `#6174e8`). Two generated, never hand-edited files arrive from
  `website/`'s `npm run design:sync`: `windows/renderer/expoxr-system.css` (with fonts in
  `windows/renderer/fonts/`) and `android/core/.../design/ExpoTokens.kt`.

### Windows

- Electron 33 → 45.2.3, electron-builder 25 → 26.18.0. The deprecated positional `console-message`
  arguments were replaced with the event object.
- Test harness: `npm run check` (ESLint recommended rules plus `node --test`, 24 offline tests over
  synthetic `fixtures/`), `npm run smoke` (real start with mock data, fails without a screenshot) and
  `npm run pack`. Stores resolve their folder through `src/paths.js`, so `LIMITLIGHT_USER_DATA` keeps
  tests and smoke runs away from real data, and modules no longer load Electron at import time.
- Windows CI on `windows-latest`: check, smoke screenshot artifact, NSIS installer artifact.
- `electron-winstaller`'s install script is denied (`allowScripts`): the Squirrel target is unused.
- Explicit provider state (`src/provider-state.js`): every provider is `loading`, `current`,
  `stale`, `error` or `unlinked`. A failed refresh after a success is now `stale` (previously it
  kept `ok: true`). The pill shows a text marker under the provider name, for example "Stale:
  Offline - updated 12m ago", "Loading..." or the error, with the retry time for rate limits.
- All six adapters return `windows[]` and coded errors (`offline`, `unauthorized`, `rate_limited`,
  `invalid_response`, `not_linked`, `no_data`, `unknown`); `Retry-After` HTTP dates are honoured.
  Settings > Accounts asks for a new sign-in only for a rejected login. Offline and rate-limited
  accounts show "temporarily unavailable" with the retry time and data age.
- "Re-check status" no longer throws away the last good numbers; a new or removed key does.
- `LIMITLIGHT_MOCK_STATES=1` adds stale, error and loading providers to the mock (used by smoke).

## Windows 1.4.0

- Baseline before this roadmap: floating usage pill, six providers, local LLM counting proxy.
