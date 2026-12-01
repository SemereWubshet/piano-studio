# Piano Studio — Living Feature Matrix

## Quick Reference for Developers & AI

- **Test tiers (`package.json`):**
  - `npm run test:sanity` — Layer 0: syntax (`node --check`, `py_compile`), ES import resolution, `getElementById` contract, `sample.abc` check, matrix links (~1s).
  - `npm run test:unit` — Layer 0 + Layer 1: JS unit (`node --test tests/unit/*.test.js`), serverless API (`tests/api/*.test.js`), Python (`pytest tests/python`) (~4s).
  - `npm run test:e2e` — Layer 2: real headless Brave (`playwright-core`, zero Chromium download) across Default, Compact, and Mobile layouts (~30s).
  - `npm run test:all` — Full Layers 0 + 1 + 2.
- **Isolation rules:** Browser E2E tests spin up `launcher.py` on an ephemeral port with `PIANO_STUDIO_SCORES_DIR` set to an OS temp dir (`tests/helpers/e2e-harness.js`) containing only `sample.abc` + synthetic fixtures. **Never read, modify, or delete personal `.abc` files in `scores/`.**
- **Maintenance rule:** When adding or changing any feature, add/update its row in this table and keep `tests/sanity-check.mjs` green.

This file is the canonical inventory of every user-facing function, layout mode, and backend endpoint in Piano Studio.
When adding or changing a feature, update its row here and keep its tests green.

- **Status values:** `Covered` (automated tests exist and are verified by Layer 0), `Planned (Phase 3)` (crawler & chaos explorer).

---

## 1. Responsive Layout Modes (High Priority)

| Feature | Trigger / Viewport | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Default Desktop layout & sheet rendering | Viewport `>= 1024px` | `css/layout.css`, `index.html` | `tests/e2e/layouts.spec.js` | Covered |
| Compact layout mode (drawers, spacing, no overlap) | Compact desktop / tablet width | `css/layout.css`, `css/sidebar.css`, `css/editor.css` | `tests/e2e/layouts.spec.js` | Covered |
| Mobile Portrait layout (overlay drawers, zero horizontal overflow) | Viewport `~390x844` & `~344x882` | `css/layout.css`, `css/sidebar.css`, `css/audio-bar.css` | `tests/e2e/layouts.spec.js` | Covered |
| Mobile Landscape layout (compact height, controls visible) | Viewport `~844x390` | `css/layout.css`, `css/audio-bar.css` | `tests/e2e/layouts.spec.js` | Covered |

---

## 2. Audio Bar & Seeker (High Priority / Fragile)

| Feature | Trigger / UI / Shortcut | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Audio bar clock formatting & total duration (`0:00 / 0:32`) | Playback load / seek | `js/audio-bar-ui.js` | `tests/unit/audio-bar-ui.test.js` | Covered |
| Base BPM calculation & tempo warp sync | `.bpm-pill` ↔ `.abcjs-midi-tempo` | `js/audio-bar-ui.js` | `tests/unit/audio-bar-ui.test.js` | Covered |
| Lead-in countdown bounds (`0–30s`), cancel & immediate start | `#lead-in-input`, `+/-` | `js/countdown.js` | `tests/unit/countdown.test.js` | Covered |
| Play / Pause & Repeat loop toggle | `P`, `R`, `.abcjs-midi-start`, `.abcjs-midi-loop` | `js/music-engine.js`, `js/audio-bar-ui.js` | `tests/e2e/audio-bar.spec.js` | Covered |
| Progress bar click & drag seeker across Default & Mobile | `.abcjs-midi-progress-background` | `js/audio-bar-ui.js`, `css/audio-bar.css` | `tests/e2e/audio-bar.spec.js` | Covered |
| Audio bar integrity across Default, Compact & Mobile modes | Viewport resize + play/seek/tempo | `js/audio-bar-ui.js`, `css/audio-bar.css` | `tests/e2e/audio-bar.spec.js` | Covered |
| Tune audio export (Download song — MP3, WAV & MIDI at custom BPM) | Tune `⋮` menu → `Download song` | `js/audio-export.js`, `js/sidebar.js`, `css/sidebar.css` | `tests/unit/audio-export.test.js`, `tests/e2e/audio-export.spec.js` | Covered |
| Score folder audio export (Export music — ZIP of MP3/WAV/MIDI songs) | Score `⋮` menu → `Export music` | `js/audio-export.js`, `js/sidebar.js`, `css/sidebar.css` | `tests/unit/audio-export.test.js`, `tests/e2e/audio-export.spec.js` | Covered |
| Library audio export (Export music — ZIP with nested score folders) | Top `•••` menu → `Export music` | `js/audio-export.js`, `js/owner-auth.js`, `css/sidebar.css` | `tests/unit/audio-export.test.js`, `tests/e2e/audio-export.spec.js` | Covered |

---

## 3. Score Parsing, State & Sheet Rendering

| Feature | Trigger / UI / Shortcut | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Multi-tune `.abc` splitting (`X:1`, `X:2`, ...) | File load / edit | `js/music-engine.js` | `tests/unit/music-engine.test.js` | Covered |
| Central app state (`setActiveFile`, `setMeasureLoop`, `setZoomLevel`, `toggleExpandedFile`) | App navigation | `js/state.js` | `tests/unit/state.test.js` | Covered |
| SVG sheet music rendering & title/composer extraction | Tune select / boot | `js/music-engine.js`, `js/app.js` | `tests/e2e/boot-and-scores.spec.js` | Covered |
| Sidebar score list, accordion expand/collapse & `localStorage` restore | `S`, sidebar buttons | `js/sidebar.js`, `js/app.js` | `tests/e2e/boot-and-scores.spec.js` | Covered |
| ABC Score Editor live save & shortcut suppression while typing | `E`, `Ctrl+Enter`, `#abc-source` | `js/editor.js` | `tests/e2e/editor.spec.js` | Covered |

---

## 4. Zoom, Focus Mode & Measure Loop

| Feature | Trigger / UI / Shortcut | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Zoom clamping `[0.5, 3.0]` & state precision | `+`, `-`, `0` | `js/state.js` | `tests/unit/state.test.js` | Covered |
| Zoom In / Out / Reset & Focus Mode synchronization | `+`, `-`, `0`, `F`, `Esc` | `js/focus-controls.js` | `tests/e2e/zoom-focus.spec.js` | Covered |
| Mobile touchscreen pinch-to-zoom (Normal & Focus Mode) | Two-finger pinch on `#sheet-wrapper` | `js/focus-controls.js`, `css/layout.css` | `tests/unit/focus-controls.test.js`, `tests/e2e/zoom-focus.spec.js` | Covered |
| Measure-range loop selection & clearing | Click measures, `Esc` | `js/measure-loop.js` | `tests/e2e/measure-loop.spec.js` | Covered |

---

## 5. Piano Keyboard, Synth, MIDI & Practice Modes

| Feature | Trigger / UI / Shortcut | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| MIDI-to-frequency (`440 Hz` A4) & voice/sustain persistence | Voice menu, sustain `♪` | `js/piano-synth.js` | `tests/unit/piano-synth.test.js` | Covered |
| MIDI-to-ABC pitch conversion across octaves & accidentals | Live MIDI recording | `js/midi-recorder.js` | `tests/unit/midi-recorder.test.js` | Covered |
| Wait Mode step extraction & simultaneous chord merging | `W` / `#btn-wait-mode` | `js/wait-mode.js` | `tests/unit/wait-mode.test.js` | Covered |
| Interactive 61-key piano tray, key lighting & voice selector UI | `K`, piano keys, voice menu | `js/piano-keyboard.js`, `js/app.js` | `tests/e2e/piano-and-midi.spec.js` | Covered |
| Wait Mode (`W`) & Timing Coach (`T`) live flows with synthetic MIDI & tempo scaling | Synthetic MIDI / keys / BPM pill | `js/wait-mode.js`, `js/timing-coach.js`, `js/midi-engine.js` | `tests/unit/timing-coach.test.js`, `tests/e2e/piano-and-midi.spec.js` | Covered |
| Keyboard Shortcuts Dialog | `?` / `#btn-shortcuts` | `js/sidebar.js`, `index.html` | `tests/e2e/boot-and-scores.spec.js` | Covered |

---

## 6. Local Backend, Cloud Sync & Serverless API

| Feature | Trigger / Endpoint | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Local HTTP server (`/heartbeat`, `/save/`, `/delete/`, traversal & `sample.abc` protection) | `launcher.py` | `launcher.py` | `tests/python/test_launcher.py` | Covered |
| Local-first cloud sync (`load_env_local`, `review_pending_edits`, `push_local_scores`) | `sync.py` | `sync.py` | `tests/python/test_sync.py` | Covered |
| Owner passphrase & HMAC session token auth | `api/_lib/auth.js`, `api/auth.js` | `api/_lib/auth.js`, `api/auth.js` | `tests/api/auth.test.js` | Covered |
| Public/authenticated score listing & save/delete/pending API | `api/scores.js`, `api/save.js` | `api/scores.js`, `api/save.js` | `tests/api/scores-and-save.test.js` | Covered |

---

## 7. Automated Exploration & Structural Integrity

| Feature | Trigger | Source Module(s) | Test File(s) | Status |
| :--- | :--- | :--- | :--- | :--- |
| Syntax, ES import graph, DOM ID contracts, `sample.abc`, matrix links | `npm run test:sanity` | All JS, Python, HTML | `tests/sanity-check.mjs` | Covered |
| Structured feature crawler & mode-combination matrix | `npm run test:explore` | Full app | `tests/explore/crawler.spec.js` | Planned (Phase 3) |
| Seeded chaos / monkey interaction explorer | `npm run test:explore` | Full app | `tests/explore/monkey.spec.js` | Planned (Phase 3) |
