<div align="center">
  <img src="assets/logo.svg" alt="Piano Studio Logo" width="76" />
  <h1>Piano Studio</h1>
  <p>A lightweight piano practice studio powered by human-readable ABC notation (<code>.abc</code>).</p>
  <p><strong>🎹 Available at <a href="https://piano.semere.dev">piano.semere.dev</a></strong></p>
</div>

---

This repository contains the source code behind **[piano.semere.dev](https://piano.semere.dev)**. If you just want to practice, head straight to the website. If you're a developer or prefer running it offline with your own local `.abc` repertoire, feel free to clone the repo and run it locally using the instructions below.

- **The Frontend:** Native browser ES modules, modular CSS, and vanilla `abcjs` for crisp SVG sheet music rendering and Web Audio MIDI synthesis.
- **The Backend:** A tiny Python server (`launcher.py`) for local file I/O, live reload syncing, and automatic port cleanup when tabs are closed.
- **The OS Bridge:** An optional `piano://` protocol for Linux + Chromium that lets you launch the local studio in one click from a bookmark.

---

## ✨ Features

- 🎼 **Live ABC Sheet Music Rendering:** Automatically renders multi-tune ABC files into crisp, interactive SVG scores. Edit ABC code on the fly and save changes straight back to disk with automatic reloads.
- 🔁 **Measure-Range Practice Looping:** Highlight and loop specific bars across regular playback, Timing Coach, and Wait Mode at any tempo.
- 🔊 **Integrated Web Audio Playback:** Synth playback with real-time note highlighting, BPM tempo control, lead-in countdown, progress scrubbing, and repeat looping.
- 🎧 **Audio & MIDI Export:** Export any tune, score folder, or your entire library as MP3 (192 kbps), WAV, or MIDI at custom tempos.
- 🎹 **Interactive Light-Up Piano & USB MIDI Mirror:** 61-key piano tray (C2–C7) with velocity-sensitive acoustic synthesis, multiple selectable piano voices (Concert Grand, Warm Upright, Rhodes EP, CP80, Synth Keyboard), toggleable Sustain Pedal, live USB MIDI hardware mirroring, and live MIDI-to-ABC recording.
- 🎯 **"Wait-For-Me" Practice Mode (`W`):** Interactive sheet follower that pauses on each note or polyphonic chord until you play the exact keys on your MIDI keyboard, with hold-duration tracking.
- ⏱️ **Live Timing Coach (`T`):** Engraved timing accuracy marks directly on the staff (on-time, drifting, wrong pitch) that work both alongside audio playback and in silent tempo auto-start mode.
- 📱 **Desktop, Compact & Mobile Ready:** Responsive layout supporting desktop, compact windows, and mobile portrait/landscape with overlay drawers and touch-friendly controls.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | Save changes in ABC Code Editor |
| <kbd>P</kbd> | Play / Pause Audio Playback |
| <kbd>R</kbd> | Toggle Repeat / Loop Playback |
| <kbd>W</kbd> | Toggle "Wait-For-Me" Interactive Practice Mode |
| <kbd>T</kbd> | Toggle Timing Coach Marks |
| <kbd>K</kbd> | Toggle Light-Up Piano Tray |
| <kbd>F</kbd> | Toggle Fullscreen Focus Mode |
| <kbd>S</kbd> | Toggle Sidebar |
| <kbd>E</kbd> | Toggle ABC Score Editor |
| <kbd>Esc</kbd> | Exit Focus Mode (or clear selected measure loop) |
| <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Zoom In / Zoom Out / Reset Zoom to 100% |
| <kbd>Ctrl</kbd> + Mouse Wheel / Pinch | Smooth zoom over sheet music (desktop & touchscreens) |

*(Keyboard shortcuts are automatically suppressed while typing in the ABC editor, except <kbd>Ctrl</kbd> + <kbd>Enter</kbd> to save.)*

---

## 📂 Project Structure

Piano Studio is architected into clean, single-responsibility modules with zero build steps or bundlers required:

```
piano-studio/
├── api/            # Serverless API endpoints for hosted deployment
├── assets/         # App logo and static assets
├── css/            # Modular component stylesheets
├── js/             # Vanilla ES modules (rendering, synth, MIDI, practice modes)
├── scores/         # Local .abc sheet music library
├── tests/          # Automated sanity, unit, API, Python, and browser E2E tests
├── launcher.py     # Local HTTP server, watchdog, and save endpoints
├── sync.py         # Local-first score sync utility
├── launcher.html   # Lightweight trigger page for OS protocol launch
├── index.html      # Main application shell
└── style.css       # Master stylesheet importing css/ modules
```

---

## 🚀 How to Run It

> **Local vs. Online:** When running locally via `launcher.py`, all scores are editable out of the box. If you deploy your own online instance, score editing and saving can be gated behind an optional passphrase configured via environment variables.

### Method 1: The Quick Start (Terminal)

The fastest way to run the studio is via Python:

1. Open a terminal in the project directory.
2. Start the launcher:
   ```bash
   python launcher.py
   ```
3. Open your browser and go to `http://localhost:8000`.

---

### Method 2: Seamless Desktop Integration (Zero-Terminal Experience)

For daily practice, you can launch Piano Studio directly from a browser bookmark with zero open terminals:

#### 1. Register the Custom Protocol in Linux
Create a desktop entry so Linux recognizes the `piano://` protocol:

* Create `~/.local/share/applications/piano-studio.desktop` with:
  ```ini
  [Desktop Entry]
  Name=Piano Launcher
  Exec=/usr/bin/python3 /path/to/launcher.py %u
  Type=Application
  Terminal=false
  MimeType=x-scheme-handler/piano;
  ```
* Update your desktop database and register the protocol handler:
  ```bash
  update-desktop-database ~/.local/share/applications/
  xdg-mime default piano-studio.desktop x-scheme-handler/piano
  ```

#### 2. Whitelist the Protocol in Chromium / Brave
To suppress the browser security confirmation popup:

* Create `/etc/brave/policies/managed/piano_policy.json` (or `/etc/opt/chrome/policies/managed/piano_policy.json`):
  ```json
  {
    "AutoLaunchProtocolsFromOrigins": [
      {
        "allowed_origins": [ "*" ],
        "protocol": "piano"
      }
    ]
  }
  ```

#### 3. Restart Browser & Bookmark `launcher.html`
* Restart your browser (`brave://restart` or `chrome://restart`) to load policies.
* Bookmark `launcher.html` using its absolute Linux file path (e.g. `file:///home/semere/Desktop/sources/piano-studio/launcher.html`).
* Clicking the bookmark triggers the `piano://start` protocol in an invisible frame, instantly wakes `launcher.py`, and seamlessly redirects you to `http://localhost:8000` the millisecond Python is ready.

---

## 🎼 Adding Sheet Music (`scores/`)

1. Drop `.abc` files directly into the `scores/` directory.
2. Multi-tune files (using standard ABC `X:1`, `X:2` tune headers) are automatically parsed into expandable folders in the sidebar.
3. Edits made outside the app (e.g. in VS Code) or inside the built-in drawer sync automatically through the background watcher.

> **Note on Git Tracking:** `.gitignore` tracks the `scores/` folder and `sample.abc` template, but ignores personal score files so your practice library stays private.

---

## 🎨 Customizing Themes

Colors and dimensions are cleanly isolated in [`css/variables.css`](css/variables.css). To adjust the theme (e.g. player colors, seeker bar, highlights), simply edit the variables under `:root`:

```css
--player-bg: #0f172a;        /* Midnight navy pill */
--seeker-fill-color: #fbbf24;/* Luminous gold progress bar */
--accent: #1d4ed8;           /* Navy accent */
```