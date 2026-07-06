# Contributing to WaveFlare

Thanks for your interest in contributing! WaveFlare is a small, vanilla-JS project — no build step, no framework, no npm install. Jumping in is easy.

## 🐛 Bug reports

Before filing a bug, please:
1. Check [existing issues](../../issues) to avoid duplicates.
2. Reproduce it on the latest version.
3. Include the **site URL**, **browser version**, and **steps to reproduce**.

Use the "Report a bug" button in the popup — it auto-captures diagnostics (version, site, browser) that help a lot.

## ✨ Feature ideas

Open an issue with the `enhancement` label. Keep the scope narrow — "support for site X" or "add a warm-orange theme" is great. "Make it better" is hard to act on.

## 🛠️ Local development

No dependencies. No build. No transpiler.

```bash
# 1. Clone
git clone https://github.com/mak-thevar/waveflare-chrome.git
cd waveflare

# 2. Load in Chrome
#    chrome://extensions → Developer mode ON → Load unpacked → select this folder

# 3. Make changes, then click "Reload" on the extension card
```

That's it. Edit the JS, reload, test.

### Project layout (where things live)

| Path | What it is |
|---|---|
| `content/content.js` | Audio routing + the canvas renderer (the visualizer itself) |
| `offscreen/offscreen.js` | Tab-capture analyser (runs in a hidden doc; MUST use `setInterval`, not `rAF`) |
| `service-worker.js` | Orchestration, offscreen lifecycle, message relay |
| `popup/` | Toolbar UI (compact) |
| `options/` | Advanced settings page |
| `analytics.js` + `config.js` | GA4 client; disabled locally (placeholders only) |
| `manifest.json` | Permissions, host patterns, icons |

### Code style

- Vanilla JS, no TypeScript, no bundler.
- Use `const`/`let`, arrow functions, optional chaining.
- No external libraries (keep the extension lightweight).
- Tabs for indentation (matches existing files).
- Run `node --check <file>` on any JS you change — it must parse cleanly.

## 🎨 Adding a theme

Themes live in `content/content.js` in the `THEMES` object. Each theme has:
- `hueBase` — the anchor color (0–360)
- `hueRange` — how far the hue drifts (0 = static color)
- `saturation` — 0 = grayscale, 100 = full color
- `trail`, `barTop/Mid/Low`, `peakAlpha`, `reflectionAlpha` — visual tuning

Add the theme to `THEMES`, then add a matching `<option>` in both `popup.html` and `options.html`.

## 🎚️ Adding a preset

Presets live in `PRESETS` in both `popup/popup.js` and `options/options.js` (keep them in sync). A preset sets: `glow`, `intensity`, `smoothing`, `barDensity`. Add the name to the `<select>` in both HTML files too.

## 🌐 Supporting a new music site

1. Add the host pattern to `manifest.json` → `host_permissions` and `content_scripts.matches`.
2. If the site uses DRM (no `<audio>`/`<video>` elements), add its hostname to `shouldPreferCapture()` in `content/content.js` so it skips element mode and goes straight to tab capture.
3. Test: play audio → click the toolbar icon → verify bars animate.

## 📤 Submitting a pull request

1. Fork the repo and create a branch: `git checkout -b feature/my-thing`
2. Make your changes. Keep commits focused.
3. Run `node --check` on every JS file you touched.
4. Open a PR with a clear title and description. Link any related issue.

## ⚠️ Things to know

- **Offscreen documents can't use `requestAnimationFrame`.** It doesn't fire in hidden documents. Use `setInterval` for any loop in `offscreen/`.
- **`createMediaElementSource` can only be called once per media element.** The content script caches graphs in a `WeakMap` — don't tear down the audio graph on stop, only the canvas.
- **Don't commit real analytics keys.** `config.js` keeps `__GA_ID__` placeholders; CI injects real values at release time.
- **The manifest `description` field has a 132-character limit.** Don't exceed it or the Web Store rejects the upload.

## 📜 License

By contributing, you agree your contributions are licensed under the MIT License.
