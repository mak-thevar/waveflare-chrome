<div align="center">

<img src="icons/icon-128.png" alt="WaveFlare" width="96" height="96" />

# WaveFlare

**Turn any browser tab into a live audio light show.**

Real-time, audio-reactive frequency bars with cinematic glow — right on top of the music you're already playing.

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-install-4f7fff)](https://chromewebstore.google.com/detail/agaakblcgfcmhelmfaemhjihhddhpgog)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-46a35e)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License](https://img.shields.io/badge/license-MIT-blue)](#license)

<img src="docs/screenshots/hero.png" alt="WaveFlare visualizing music" width="1080" />

<!-- SCREENSHOT: hero.png — visualizer running full-width over a music site -->

</div>

---

## What it does

WaveFlare overlays a smooth, mirrored equalizer on the page you're on and makes it dance to whatever is playing — YouTube, Spotify, SoundCloud, and more. No uploads, no accounts, no servers. Everything runs locally in your browser.

- **Reactive frequency bars** — mirrored, peak-tracked, gradient-lit
- **Distinct visual themes** — WaveFlare, Aurora Ice, Ember Rush, Monochrome
- **One-click presets** — Balanced, Cinematic, Punch
- **Fine controls** — bar density, intensity, glow, smoothing, vertical position
- **Full-screen blackout mode** — dim the page, keep the show
- **Hybrid audio engine** — reads page media directly, falls back to tab capture for DRM sites

---

## Screenshots

| Popup controls | Advanced settings |
|:---:|:---:|
| <img src="docs/screenshots/popup.png" width="320" /> | <img src="docs/screenshots/options.png" width="320" /> |
| <!-- SCREENSHOT: popup.png --> | <!-- SCREENSHOT: options.png --> |

| Aurora Ice theme | Blackout mode |
|:---:|:---:|
| <img src="docs/screenshots/theme-aurora.png" width="320" /> | <img src="docs/screenshots/blackout.png" width="320" /> |
| <!-- SCREENSHOT: theme-aurora.png --> | <!-- SCREENSHOT: blackout.png --> |

<!-- Optional: add a GIF of the bars reacting -->
<!-- <img src="docs/screenshots/demo.gif" width="720" /> -->

---

## Install

### From the Chrome Web Store

**[➜ Install WaveFlare](https://chromewebstore.google.com/detail/agaakblcgfcmhelmfaemhjihhddhpgog)**

### From source (developer mode)

1. Download or clone this repository
2. Open `chrome://extensions`
3. Enable **Developer mode** (top-right)
4. Click **Load unpacked**
5. Select the project folder (the one containing `manifest.json`)
6. Pin **WaveFlare** from the extensions menu

---

## Usage

1. Open a supported music site and start playing something
2. Click the **WaveFlare** toolbar icon
3. Hit **Start Visualizer**
4. Tweak the theme, preset, and sliders live from the popup or **Advanced settings**

Click the icon again (or **Stop Visualizer**) to remove the overlay.

### Supported sites

YouTube · YouTube Music · Spotify · SoundCloud · Bandcamp · Deezer · Tidal · Pandora · Apple Music

> DRM-protected players (Spotify, Tidal, Apple Music, etc.) are read through Chrome's tab-capture pipeline. Make sure audio is actually playing and you've interacted with the page before starting.

---

## Settings

| Control | What it does |
|---|---|
| **Theme** | Color identity of the bars and glow |
| **Preset** | One-tap combos of the sliders below |
| **Bar density** | Number of frequency bars |
| **Intensity** | How tall bars react to volume |
| **Glow** | Strength of the ambient glow field |
| **Smoothing** | How fluid vs. snappy the motion feels |
| **Y Position** | Vertical placement of the baseline |
| **Mirror** | Symmetric bars from center |
| **Reflection** | Soft reflection beneath the bars |
| **Blackout** | Full-screen dark backdrop |
| **Capture fallback** | Use tab capture when page media isn't accessible |

---

## How it works

WaveFlare picks the cheapest reliable path to the audio:

```
┌─────────────┐   page has <audio>/<video>?   ┌──────────────────────┐
│ Content     │ ────────────yes──────────────▶ │ Web Audio AnalyserNode│
│ script      │                                └──────────────────────┘
│ (per tab)   │   DRM / no media element?      ┌──────────────────────┐
│             │ ────────────yes──────────────▶ │ Tab capture ▶ offscreen│
└─────────────┘                                └──────────────────────┘
        │                                                  │
        └──────────── frequency bins ─────────────────────┘
                            │
                    ┌───────▼────────┐
                    │ Canvas renderer │  (requestAnimationFrame)
                    └────────────────┘
```

- **Element mode** — a `MediaElementAudioSourceNode` + `AnalyserNode` on the page's own media (cached per element)
- **Capture mode** — `chrome.tabCapture` → an offscreen document analyses the stream (uses `setInterval`, since `requestAnimationFrame` doesn't fire in hidden docs) and relays bins to the content script
- **Renderer** — a single canvas overlay, DPR-aware, low-allocation `rAF` loop

---

## Project structure

```
waveflare/
├── manifest.json          # MV3 manifest
├── service-worker.js       # orchestration + offscreen lifecycle
├── analytics.js            # optional GA4 event client (disabled by default)
├── content/
│   ├── content.js          # audio routing + canvas renderer
│   └── webaudio-hook.js     # page-context Web Audio hook (DRM sites)
├── offscreen/
│   ├── offscreen.html
│   └── offscreen.js         # tab-capture analyser
├── popup/                   # toolbar UI
├── options/                 # advanced settings page
└── icons/
```

---

## Privacy

WaveFlare processes audio **entirely on your device**. It does not record, upload, or transmit any audio. No account, no tracking of what you listen to. Optional, self-hosted usage analytics (install count, theme/preset popularity) are **off by default** and contain no personal or audio data.

---

## Tech

- Manifest V3, vanilla JS (no framework, no build step)
- Web Audio API (`AnalyserNode`)
- `chrome.tabCapture` + offscreen documents
- Canvas 2D rendering

## Contributing

Contributions are welcome! Whether it's a bug report, a new theme, or support for a new music site — see [**CONTRIBUTING.md**](./CONTRIBUTING.md) for setup instructions and guidelines.

If you find a security issue, please see [**SECURITY.md**](./SECURITY.md).

---

## License

MIT © [Mak Thevar](https://mak-thevar.dev)

---

<div align="center">

Made by **[Mak Thevar](https://mak-thevar.dev)**

</div>
