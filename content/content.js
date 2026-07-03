(() => {
  const BOOT_KEY = "__waveFlareBooted";
  if (window[BOOT_KEY]) return;
  window[BOOT_KEY] = true;

  const track = (event, ...params) => {
    try { chrome.runtime.sendMessage({ type: "WAVEFLARE_ANALYTICS", event, params }); } catch {}
  };


  const DEFAULT_SETTINGS = {
    theme: "waveflare",
    preset: "balanced",
    allowCaptureFallback: true,
    barDensity: 72,
    intensity: 1,
    glow: 0.9,
    smoothing: 0.82,
    mirror: true,
    reflection: true,
    blackout: false,
    yPosition: 84
  };

  const THEMES = {
    waveflare: {
      hueBase: 205,      // electric cyan/blue
      hueRange: 90,      // drifts toward purple
      saturation: 100,
      trail: 0.22,
      barTop: 72,
      barMid: 58,
      barLow: 46,
      peakAlpha: 0.9,
      reflectionAlpha: 0.1
    },
    aurora: {
      hueBase: 150,      // green/emerald
      hueRange: 60,      // drifts toward teal/cyan
      saturation: 85,
      trail: 0.18,
      barTop: 70,
      barMid: 58,
      barLow: 46,
      peakAlpha: 0.85,
      reflectionAlpha: 0.12
    },
    ember: {
      hueBase: 12,       // deep red/orange
      hueRange: 45,      // drifts toward amber/gold
      saturation: 100,
      trail: 0.25,
      barTop: 62,
      barMid: 52,
      barLow: 42,
      peakAlpha: 0.92,
      reflectionAlpha: 0.08
    },
    monochrome: {
      hueBase: 220,      // faint cool tint
      hueRange: 0,       // no color drift
      saturation: 0,     // pure grayscale
      trail: 0.2,
      barTop: 92,
      barMid: 78,
      barLow: 62,
      peakAlpha: 0.75,
      reflectionAlpha: 0.06
    }
  };


  const MEDIA_GRAPH = new WeakMap();

  const state = {
    running: false,
    starting: false,
    mode: null,
    renderer: null,
    cleanup: null,
    captureBins: null,
    modeData: null,
    currentSettings: null,
    captureTabId: null
  };

  class WaveFlareRenderer {
    constructor(settings, readBins) {
      this.settings = settings;
      this.theme = THEMES[settings.theme] || THEMES.waveflare;
      this.readBins = readBins;
      this.canvas = document.createElement("canvas");
      this.ctx = this.canvas.getContext("2d", { alpha: true, desynchronized: true });

      this.rafId = 0;
      this.width = 0;
      this.height = 0;
      this.centerX = 0;
      this.baseline = 0;
      this.maxBarHeight = 0;
      this.dpr = 1;
      this.barWidth = 3;
      this.gap = 2;
      this.barsPerSide = 48;
      this.peaks = new Float32Array(this.barsPerSide);
      this.resizeListener = () => this.resize();

      this.canvas.style.cssText = [
        "position:fixed",
        "inset:0",
        "z-index:2147483647",
        "pointer-events:none",
        "background:transparent"
      ].join(";");
      this.applyCanvasMode();

      this.canvas.setAttribute("aria-hidden", "true");
    }

    start() {
      if (!this.ctx) throw new Error("Canvas context unavailable");
      document.documentElement.appendChild(this.canvas);
      this.resize();
      window.addEventListener("resize", this.resizeListener, { passive: true });
      this.rafId = requestAnimationFrame((t) => this.render(t));
    }

    stop() {
      cancelAnimationFrame(this.rafId);
      window.removeEventListener("resize", this.resizeListener);
      this.canvas.remove();
    }

    updateSettings(nextSettings) {
      this.settings = nextSettings;
      this.theme = THEMES[nextSettings.theme] || THEMES.waveflare;
      this.applyCanvasMode();
      this.resize();
    }

    applyCanvasMode() {
      this.canvas.style.mixBlendMode = this.settings.blackout ? "normal" : "screen";
    }

    resize() {
      this.dpr = clampNumber(window.devicePixelRatio || 1, 1, 2);
      this.width = window.innerWidth;
      this.height = window.innerHeight;

      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;

      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.globalCompositeOperation = "source-over";

      this.centerX = Math.floor(this.width * 0.5);
      const yPosition = clampNumber(this.settings.yPosition, 40, 95);
      this.baseline = Math.floor(this.height * (yPosition / 100));
      this.maxBarHeight = Math.max(80, Math.floor(this.height * 0.55));

      this.gap = clampInt(Math.round(this.width / 780), 1, 4);

      const target = clampInt(this.settings.barDensity || 72, 24, 144);
      this.barsPerSide = this.settings.mirror ? Math.max(12, Math.floor(target / 2)) : target;

      const available = this.settings.mirror ? this.width * 0.45 : this.width * 0.9;
      this.barsPerSide = Math.min(this.barsPerSide, Math.max(12, Math.floor(available / (2 + this.gap))));

      this.barWidth = Math.max(
        1,
        Math.floor((available - (this.barsPerSide - 1) * this.gap) / this.barsPerSide)
      );

      this.peaks = new Float32Array(this.barsPerSide);
    }

    render(time) {
      const bins = this.readBins();
      if (!bins || bins.length === 0) {
        this.rafId = requestAnimationFrame((t) => this.render(t));
        return;
      }

      const intensity = clampNumber(this.settings.intensity, 0.5, 2);
      const glowScale = clampNumber(this.settings.glow, 0, 1.8);

      const bass = avgBand(bins, 0.01, 0.08);
      const mids = avgBand(bins, 0.08, 0.28);
      const highs = avgBand(bins, 0.28, 0.75);
      const energy = clampNumber((bass * 0.45 + mids * 0.35 + highs * 0.2) / 255, 0, 1);

      // Theme-anchored hue: drifts within the theme's band, not the full rainbow
      const sat = this.theme.saturation;
      const drift = (Math.sin(time * 0.0004) * 0.5 + 0.5) * this.theme.hueRange;
      const baseHue = this.theme.hueBase + drift;
      const themedHue = (baseHue + 20) % 360;

      this.ctx.fillStyle = this.settings.blackout ? "rgba(2, 4, 10, 0.94)" : `rgba(4, 8, 22, ${this.theme.trail})`;
      this.ctx.fillRect(0, 0, this.width, this.height);

      const glow = this.ctx.createRadialGradient(
        this.centerX,
        this.baseline - this.maxBarHeight * 0.45,
        0,
        this.centerX,
        this.baseline - this.maxBarHeight * 0.45,
        this.maxBarHeight
      );
      glow.addColorStop(0, `hsla(${themedHue} ${sat}% 62% / ${0.12 + energy * 0.28 * glowScale})`);
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      this.ctx.fillStyle = glow;
      this.ctx.fillRect(0, this.baseline - this.maxBarHeight, this.width, this.maxBarHeight * 1.45);

      const barGrad = this.ctx.createLinearGradient(0, this.baseline - this.maxBarHeight, 0, this.baseline + 10);
      barGrad.addColorStop(0, `hsla(${(baseHue + this.theme.hueRange * 0.3) % 360} ${sat}% ${this.theme.barTop}% / 0.96)`);
      barGrad.addColorStop(0.5, `hsla(${baseHue % 360} ${sat}% ${this.theme.barMid}% / 0.93)`);
      barGrad.addColorStop(1, `hsla(${(baseHue - this.theme.hueRange * 0.4 + 360) % 360} ${sat}% ${this.theme.barLow}% / 0.9)`);

      const peakDecay = 1.4 + energy * 2.4;
      const reflectionAlpha = this.settings.reflection ? this.theme.reflectionAlpha : 0;
      const spectrumCap = Math.floor(bins.length * 0.92);

      if (this.settings.mirror) {
        const rightStartX = this.centerX + this.gap;
        const leftStartX = this.centerX - this.barWidth - this.gap;

        for (let i = 0; i < this.barsPerSide; i += 1) {
          const sample = sampleBucket(bins, i, this.barsPerSide, spectrumCap);
          const eased = (sample / 255) ** 1.92;
          const h = 6 + eased * this.maxBarHeight * intensity;

          this.peaks[i] = h > this.peaks[i] ? h : Math.max(h, this.peaks[i] - peakDecay);

          const xR = rightStartX + i * (this.barWidth + this.gap);
          const xL = leftStartX - i * (this.barWidth + this.gap);
          drawBar(this.ctx, xR, this.baseline, this.barWidth, h, barGrad, reflectionAlpha);
          drawBar(this.ctx, xL, this.baseline, this.barWidth, h, barGrad, reflectionAlpha);

          this.ctx.fillStyle = `rgba(255, 255, 255, ${this.theme.peakAlpha})`;
          this.ctx.fillRect(xR, this.baseline - this.peaks[i] - 2, this.barWidth, 2);
          this.ctx.fillRect(xL, this.baseline - this.peaks[i] - 2, this.barWidth, 2);
        }
      } else {
        const startX = Math.floor(this.width * 0.05);
        for (let i = 0; i < this.barsPerSide; i += 1) {
          const sample = sampleBucket(bins, i, this.barsPerSide, spectrumCap);
          const eased = (sample / 255) ** 1.86;
          const h = 6 + eased * this.maxBarHeight * intensity;
          this.peaks[i] = h > this.peaks[i] ? h : Math.max(h, this.peaks[i] - peakDecay);

          const x = startX + i * (this.barWidth + this.gap);
          drawBar(this.ctx, x, this.baseline, this.barWidth, h, barGrad, reflectionAlpha);
          this.ctx.fillStyle = `rgba(255, 255, 255, ${this.theme.peakAlpha})`;
          this.ctx.fillRect(x, this.baseline - this.peaks[i] - 2, this.barWidth, 2);
        }
      }

      this.ctx.strokeStyle = `hsla(${themedHue % 360} ${sat}% 74% / ${0.35 + energy * 0.4})`;
      this.ctx.lineWidth = 1.5;
      this.ctx.beginPath();
      this.ctx.moveTo(0, this.baseline + 1);
      this.ctx.lineTo(this.width, this.baseline + 1);
      this.ctx.stroke();

      this.rafId = requestAnimationFrame((t) => this.render(t));
    }
  }

  function drawBar(ctx, x, baseline, width, height, fill, reflectionAlpha) {
    const y = baseline - height;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, width, height);

    if (reflectionAlpha > 0) {
      ctx.fillStyle = `rgba(180, 220, 255, ${reflectionAlpha})`;
      ctx.fillRect(x, baseline + 8, width, height * 0.28);
    }
  }

  function sampleBucket(bins, index, total, cap) {
    const from = Math.floor((index / total) * cap);
    const to = Math.max(from + 1, Math.floor(((index + 1) / total) * cap));
    let peak = 0;
    for (let i = from; i < to; i += 1) {
      const value = bins[i];
      if (value > peak) peak = value;
    }
    return peak;
  }

  function avgBand(bins, fromRatio, toRatio) {
    const start = Math.floor(bins.length * fromRatio);
    const end = Math.max(start + 1, Math.floor(bins.length * toRatio));
    let sum = 0;
    for (let i = start; i < end; i += 1) sum += bins[i];
    return sum / (end - start);
  }

  function clampInt(value, min, max) {
    return Math.min(max, Math.max(min, value | 0));
  }

  function clampNumber(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function getMergedSettings(stored) {
    return {
      ...DEFAULT_SETTINGS,
      ...(stored || {})
    };
  }

  function loadSettings() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.sync?.get) {
        resolve(getMergedSettings(state.currentSettings || DEFAULT_SETTINGS));
        return;
      }

      try {
        chrome.storage.sync.get(DEFAULT_SETTINGS, (stored) => {
          if (chrome.runtime?.lastError) {
            resolve(getMergedSettings(state.currentSettings || DEFAULT_SETTINGS));
            return;
          }

          resolve(getMergedSettings(stored));
        });
      } catch {
        resolve(getMergedSettings(state.currentSettings || DEFAULT_SETTINGS));
      }
    });
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: "runtime-unavailable" });
        return;
      }

      chrome.runtime.sendMessage(message, (response) => {
        const error = chrome.runtime.lastError;
        if (error) {
          console.warn("[WaveFlare] sendRuntimeMessage error:", error.message);
          resolve({ ok: false, error: error.message });
          return;
        }
        if (!response?.ok) {
          console.warn("[WaveFlare] Capture start failed:", response?.error || "unknown");
        }
        resolve(response || { ok: true });
      });
    });
  }

  function getMediaCandidates() {
    const media = [...document.querySelectorAll("audio, video")].filter(
      (el) => el.readyState >= 1 && !el.ended
    );
    return media;
  }

  function pickMediaElement() {
    const media = getMediaCandidates();
    const active = media
      .filter((el) => !el.paused && !el.muted && el.volume > 0)
      .sort((a, b) => (b.currentTime || 0) - (a.currentTime || 0))[0];
    const chosen = active || media[0] || null;
    return chosen;
  }

  function shouldPreferCapture(settings) {
    if (!settings?.allowCaptureFallback) return false;
    const host = window.location.hostname || "";
    return (
      host === "open.spotify.com" || host.endsWith(".spotify.com") ||
      host === "listen.tidal.com" ||
      host === "music.apple.com" ||
      host.endsWith(".pandora.com") ||
      host.endsWith(".deezer.com")
    );
  }

  function applySettingsToRunning(nextSettings) {
    state.currentSettings = nextSettings;
    if (!state.running || !state.renderer) return;

    state.renderer.updateSettings(nextSettings);

    if (state.mode === "element" && state.modeData?.analyser) {
      state.modeData.analyser.smoothingTimeConstant = clampNumber(nextSettings.smoothing, 0.65, 0.96);
    }
  }

  async function tryStartElementMode(settings) {
    const media = pickMediaElement();
    if (!media) {
      console.warn("[WaveFlare] No media element found");
      return false;
    }

    let graph = MEDIA_GRAPH.get(media);
    if (!graph) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        console.warn("[WaveFlare] AudioContext not available");
        return false;
      }

      try {
        const audioCtx = new AudioCtx();
        const source = audioCtx.createMediaElementSource(media);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = clampNumber(settings.smoothing, 0.65, 0.96);
        analyser.minDecibels = -95;
        analyser.maxDecibels = -18;

        source.connect(analyser);
        analyser.connect(audioCtx.destination);
        await audioCtx.resume();

        const data = new Uint8Array(analyser.frequencyBinCount);
        const readBins = () => {
          analyser.getByteFrequencyData(data);
          return data;
        };

        graph = { audioCtx, source, analyser, data, readBins };
        MEDIA_GRAPH.set(media, graph);
      } catch (err) {
        console.error("[WaveFlare] Failed to create audio graph:", err);
        return false;
      }
    }

    const renderer = new WaveFlareRenderer(settings, graph.readBins);
    renderer.start();
    state.running = true;
    state.mode = "element";
    state.currentSettings = settings;
    state.modeData = { analyser: graph.analyser };
    state.renderer = renderer;
    track("start", "element");
    state.cleanup = () => {
      renderer.stop();
      state.renderer = null;
    };

    return true;
  }

  async function tryStartCaptureMode(settings, tabId) {
    const size = clampInt((settings.barDensity || 72) * 2, 64, 256);
    state.captureBins = new Uint8Array(size);

    const response = await sendRuntimeMessage({
      type: "WAVEFLARE_CAPTURE_START",
      tabId,
      settings
    });


    if (!response?.ok) return false;

    const renderer = new WaveFlareRenderer(settings, () => state.captureBins);
    renderer.start();
    state.running = true;
    state.mode = "capture";
    state.currentSettings = settings;
    state.modeData = null;
    state.captureTabId = tabId || null;
    state.renderer = renderer;
    track("start", "capture");
    state.cleanup = async () => {
      await sendRuntimeMessage({ type: "WAVEFLARE_CAPTURE_STOP", tabId: state.captureTabId });
    };

    return true;
  }

  function tryStartWebAudioMode(settings) {
    const binCount = clampInt((settings.barDensity || 72) * 2, 64, 144);
    window.__waveFlareBinCount = binCount;
    state.captureBins = new Uint8Array(binCount);

    state.running = true;
    state.mode = "webAudio";
    state.currentSettings = settings;
    state.modeData = null;

    const renderer = new WaveFlareRenderer(settings, () => state.captureBins);
    renderer.start();
    state.renderer = renderer;

    state.cleanup = () => {
      renderer.stop();
      state.renderer = null;
    };

    return true;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (!event.data || event.data.type !== "WAVEFLARE_WEBAUDIO_DATA") return;
    if (!Array.isArray(event.data.bins)) return;

    if (!state.captureBins || state.captureBins.length !== event.data.bins.length) {
      state.captureBins = new Uint8Array(event.data.bins.length);
    }

    const limit = Math.min(event.data.bins.length, state.captureBins.length);
    for (let i = 0; i < limit; i += 1) {
      state.captureBins[i] = event.data.bins[i] & 255;
    }
  });

  function ingestCaptureBins(values) {
    if (!Array.isArray(values) || values.length === 0) return;

    if (!state.captureBins || state.captureBins.length !== values.length) {
      state.captureBins = new Uint8Array(values.length);
    }

    const limit = Math.min(values.length, state.captureBins.length);
    for (let i = 0; i < limit; i += 1) {
      state.captureBins[i] = values[i] & 255;
    }
  }

  async function stopVisualizer() {
    if (state.renderer) {
      state.renderer.stop();
      state.renderer = null;
    }

    if (state.cleanup) {
      try {
        await state.cleanup();
      } catch (err) {
        console.warn("[WaveFlare] Cleanup error:", err);
      }
      state.cleanup = null;
    }

    if (state.mode) track("stop", state.mode);
    state.running = false;
    state.mode = null;
    state.modeData = null;
    state.currentSettings = null;
    state.captureTabId = null;
  }
  async function startVisualizer(trigger = "manual", tabId) {
    if (state.starting) {
      return { ok: false, running: state.running, mode: state.mode, reason: "already-starting" };
    }

    state.starting = true;

    try {
      if (state.running) await stopVisualizer();

      const settings = await loadSettings();

      const preferCapture = shouldPreferCapture(settings);
      const allowCapture = settings.allowCaptureFallback;

      let ok = false;
      if (!preferCapture) {
        ok = await tryStartElementMode(settings);
      }

      if (!ok && allowCapture) {
        ok = await tryStartCaptureMode(settings, tabId);
      }

      if (!ok) {
        if (preferCapture) {
          console.warn("[WaveFlare] Capture failed. Make sure audio is playing and you've interacted with the page, then try again.");
        } else {
          console.warn("[WaveFlare] No compatible audio source. Play media or allow tab capture.");
        }
        return { ok: false, running: false, mode: null, reason: "no-audio-source" };
      }

      return { ok: true, running: true, mode: state.mode };
    } finally {
      state.starting = false;
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message?.type) return;

    if (message.type === "WAVEFLARE_CAPTURE_DATA") {
      ingestCaptureBins(message.bins);
      return;
    }

    if (message.type === "WAVEFLARE_CAPTURE_STOPPED") {
      if (state.running && state.mode === "capture") {
        void stopVisualizer();
      }
      return;
    }

    if (message.type === "WAVEFLARE_STATUS") {
      sendResponse({ running: state.running, mode: state.mode });
      return;
    }

    if (message.type === "WAVEFLARE_STOP") {
      void stopVisualizer();
      sendResponse({ ok: true, running: false, mode: null });
      return;
    }

    if (message.type === "WAVEFLARE_SETTINGS_CHANGED") {
      void (async () => {
        const settings = message.settings ? getMergedSettings(message.settings) : await loadSettings();

        if (state.running && shouldPreferCapture(settings) && settings.allowCaptureFallback && state.mode !== "capture") {
          await startVisualizer("settings-update", message.tabId);
        } else {
          applySettingsToRunning(settings);
        }

        sendResponse({ ok: true, running: state.running, mode: state.mode });
      })();
      return true;
    }

    if (message.type === "WAVEFLARE_TOGGLE" || message.type === "WAVEFLARE_START") {
      void (async () => {
        if (message.type === "WAVEFLARE_TOGGLE" && state.running) {
          await stopVisualizer();
          sendResponse({ ok: true, running: false, mode: null });
          return;
        }

        const result = await startVisualizer(
          message.type === "WAVEFLARE_TOGGLE" ? "toggle" : "start",
          message.tabId
        );
        sendResponse(result);
      })();
      return true;
    }
  });
})();
