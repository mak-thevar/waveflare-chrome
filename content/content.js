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
    yPosition: 84,
    shape: "bars",
    beatPulse: true,
    beatSensitivity: 1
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

      // beat detection state
      this.energyHist = new Float32Array(90);   // ~1.5s baseline: long enough for a stable stddev
      this.energyIdx = 0;
      this.energyFill = 0;
      this.pulse = 0;
      this.lastBeatAt = 0;
      this.lastLevel = 0;
      this.rings = [];
      this.particles = [];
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
      // blackout hides the page, so swallow clicks — user can't see what they'd hit
      this.canvas.style.pointerEvents = this.settings.blackout ? "auto" : "none";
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

      const bass = avgBand(bins, 0.01, 0.08);
      const mids = avgBand(bins, 0.08, 0.28);
      const highs = avgBand(bins, 0.28, 0.75);
      const energy = clampNumber((bass * 0.45 + mids * 0.35 + highs * 0.2) / 255, 0, 1);

      // the visual "bass" band is really ~200Hz-1.7kHz; kick fundamentals live in the bottom ~2%
      this.detectBeat(avgBand(bins, 0, 0.02), time);
      const beat = this.settings.beatPulse ? this.pulse : 0;

      const intensity = clampNumber(this.settings.intensity, 0.5, 2) * (1 + beat * 0.25);
      const glowScale = clampNumber(this.settings.glow, 0, 1.8) * (1 + beat * 0.7);

      // Theme-anchored hue: drifts within the theme's band, not the full rainbow
      const sat = this.theme.saturation;
      const drift = (Math.sin(time * 0.0004) * 0.5 + 0.5) * this.theme.hueRange;
      const baseHue = this.theme.hueBase + drift;
      const themedHue = (baseHue + 20) % 360;

      // blackout still converges to opaque black over ~10 frames, but low alpha lets trails/smoke smear
      this.ctx.fillStyle = this.settings.blackout ? "rgba(2, 4, 10, 0.35)" : `rgba(4, 8, 22, ${this.theme.trail})`;
      this.ctx.fillRect(0, 0, this.width, this.height);

      const shape = this.settings.shape || "bars";
      const glowCY = shape === "radial" ? Math.floor(this.height * 0.5) : this.baseline - this.maxBarHeight * 0.45;
      // fill the whole canvas: a rect smaller than the gradient circle crops it mid-alpha and leaves a hard line
      const glowR = this.maxBarHeight * 1.1;
      const glowA = glowScale * (0.12 + energy * 0.28);   // glow 0 MUST mean no bloom at all
      const glow = this.ctx.createRadialGradient(this.centerX, glowCY, 0, this.centerX, glowCY, glowR);
      glow.addColorStop(0, `hsla(${themedHue} ${sat}% 62% / ${glowA})`);
      glow.addColorStop(0.35, `hsla(${themedHue} ${sat}% 62% / ${glowA * 0.45})`);
      glow.addColorStop(0.7, `hsla(${themedHue} ${sat}% 62% / ${glowA * 0.12})`);
      glow.addColorStop(1, `hsla(${themedHue} ${sat}% 62% / 0)`);
      this.ctx.fillStyle = glow;
      this.ctx.fillRect(0, 0, this.width, this.height);

      // beat ripples/particles ride behind the shape; bars & wave burst from the baseline centre
      this.drawBeatFx(this.centerX, shape === "radial" ? glowCY : this.baseline, sat);

      const fx = { bins, energy, intensity, sat, baseHue, themedHue, time, bass, mids, highs };
      if (shape === "radial") this.renderRadial(fx);
      else if (shape === "wave") this.renderWave(fx);
      else this.renderBars(fx);

      if (beat > 0.01) this.drawBeatFlash(beat, sat, themedHue);

      this.rafId = requestAnimationFrame((t) => this.render(t));
    }

    // ponytail: mean + k*stddev onset detection on the sub-bass band — no BPM tracking.
    // Must be stddev-scaled, not a fixed ratio: mastered EDM is brickwalled and the analyser's
    // own smoothing flattens transients, so a loud 4/4 kick only peaks ~25% over its own mean.
    detectBeat(level, time) {
      if (!this.settings.beatPulse) {
        this.pulse = 0;
        this.rings.length = 0;
        this.particles.length = 0;
        return;
      }

      // frame-rate independence: 144Hz laptops would otherwise decay everything 2.4x too fast
      const dt = Math.min(64, time - (this.beatLastTime || time));
      this.beatLastTime = time;
      this.beatDt = dt;

      const n = this.energyHist.length;
      const warm = this.energyFill >= n;
      let mean = 0;
      let sd = 0;
      if (warm) {
        for (let i = 0; i < n; i += 1) mean += this.energyHist[i];
        mean /= n;
        for (let i = 0; i < n; i += 1) {
          const d = this.energyHist[i] - mean;
          sd += d * d;
        }
        sd = Math.sqrt(sd / n);
      }
      this.energyHist[this.energyIdx] = level;
      this.energyIdx = (this.energyIdx + 1) % n;
      this.energyFill += 1;

      const rising = level >= this.lastLevel;
      this.lastLevel = level;

      const sens = clampNumber(this.settings.beatSensitivity, 0.5, 1.5);
      const hit =
        warm &&
        rising &&
        level > 18 &&                    // silence / room tone
        level > mean * 1.06 &&           // flat already-loud bass, no transient
        level > mean + (2.2 - sens) * sd &&
        time - this.lastBeatAt > 200;    // 200ms refractory caps at 5 hits/sec

      if (hit) {
        this.lastBeatAt = time;
        this.pulse = 1;
        const hue = this.theme.hueBase + Math.random() * this.theme.hueRange;
        if (this.rings.length < 6) {
          this.rings.push({ r: 0, a: 1, hue, speed: 5 + level / 30 });
        }
        for (let k = 0; k < 6 && this.particles.length < 80; k += 1) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 3 + Math.random() * 6;
          this.particles.push({
            x: 0,
            y: 0,
            vx: Math.cos(ang) * sp,
            vy: Math.sin(ang) * sp,
            life: 1,
            size: 2 + Math.random() * 3,
            hue: this.theme.hueBase + Math.random() * this.theme.hueRange
          });
        }
      }

      this.pulse = Math.max(0, this.pulse - dt / 280);
    }

    renderBars({ bins, energy, intensity, sat, baseHue, themedHue }) {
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

      this.drawBaselineLine(energy, sat, themedHue);
    }

    renderRadial({ bins, energy, intensity, sat, baseHue, themedHue, time, bass, mids, highs }) {
      const ctx = this.ctx;
      const cx = this.centerX;
      // ponytail: radial ignores yPosition — a centered circle reads best on every layout
      const cy = Math.floor(this.height * 0.5);
      const minR = Math.min(this.width, this.height) * 0.12;
      const maxBL = Math.min(this.width, this.height) * 0.28;
      const perSide = clampInt(this.settings.barDensity || 72, 24, 128);
      const glowOn = clampNumber(this.settings.glow, 0, 1.8) > 0.25;

      // band energies: fast attack so the core hits with the beat, smooth release
      const chase = (prev, next) => prev + (next - prev) * (next > prev ? 0.6 : 0.2);
      this.sBass = chase(this.sBass || 0, bass);
      this.sMid = chase(this.sMid || 0, mids);
      this.sTreble = chase(this.sTreble || 0, highs);
      const bassN = this.sBass / 255;
      const midN = this.sMid / 255;
      const trebleN = this.sTreble / 255;

      if (!this.rBars || this.rBars.length !== perSide) {
        this.rBars = new Float32Array(perSide);
        this.rPeaks = new Float32Array(perSide);
      }

      // slow accumulated trance spin (rate modulated, never the absolute angle)
      const dt = Math.min(50, time - (this.radialLastTime || time));
      this.radialLastTime = time;
      this.radialRot = (this.radialRot || 0) + dt * 0.00002 * (1 + energy * 0.4);
      const rot = this.radialRot - Math.PI / 2;

      // ponytail: log frequency mapping assumes 44.1kHz — close enough at 48kHz too
      const bc = bins.length;
      const logIdx = (i, tot) => Math.min(Math.floor(((20 * Math.pow(1000, i / tot)) / 22050) * bc), bc - 1);
      for (let i = 0; i < perSide; i += 1) {
        const from = logIdx(i, perSide);
        const to = Math.max(from + 1, logIdx(i + 1, perSide));
        let sum = 0;
        for (let j = from; j < to; j += 1) sum += bins[j];
        const val = sum / (to - from);
        // analyser already smooths (settings.smoothing) — snap up instantly, ease down
        this.rBars[i] = val > this.rBars[i] ? val : this.rBars[i] + (val - this.rBars[i]) * 0.25;
        this.rPeaks[i] = Math.max(this.rPeaks[i] - 1.4, this.rBars[i]);
      }

      // pulsing core
      const pulseR = minR * (0.5 + bassN * 0.5 + this.pulse * 0.15);
      const rg = ctx.createRadialGradient(cx, cy, pulseR * 0.3, cx, cy, pulseR * 1.8);
      rg.addColorStop(0, `hsla(${baseHue % 360} ${sat}% 50% / ${0.15 + bassN * 0.3})`);
      rg.addColorStop(0.5, `hsla(${(baseHue + this.theme.hueRange * 0.6) % 360} ${sat}% 50% / ${0.08 + bassN * 0.15})`);
      rg.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(cx, cy, pulseR * 1.8, 0, Math.PI * 2);
      ctx.fill();
      const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, pulseR);
      cg.addColorStop(0, `hsla(${(baseHue + 350) % 360} ${sat}% 70% / ${0.6 + bassN * 0.4})`);
      cg.addColorStop(0.6, `hsla(${baseHue % 360} ${sat}% 50% / ${0.3 + bassN * 0.3})`);
      cg.addColorStop(1, "rgba(10, 10, 30, 0)");
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
      ctx.fill();

      // waveform-style inner ring (wobble from mids — capture mode has no time-domain data)
      ctx.strokeStyle = `hsla(${themedHue % 360} ${sat}% 60% / ${0.3 + midN * 0.3})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const ws = 96;
      for (let i = 0; i <= ws; i += 1) {
        const a = (i / ws) * Math.PI * 2;
        const wob = Math.sin(a * 7 + time * 0.0015) * (2 + midN * 12);
        const r = minR * 0.9 + wob;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();

      // mirrored radial bars, gradient stroke + peak dots
      const mirrored = this.settings.mirror !== false;
      const angleStep = (Math.PI * 2) / (perSide * (mirrored ? 2 : 1));
      const sides = mirrored ? 2 : 1;
      ctx.lineCap = "round";
      ctx.lineWidth = 3;
      for (let i = 0; i < perSide; i += 1) {
        const bl = (this.rBars[i] / 255) * maxBL * intensity;
        const pl = (this.rPeaks[i] / 255) * maxBL * intensity;
        const hue = (baseHue + (i / perSide) * 160) % 360;
        for (let side = 0; side < sides; side += 1) {
          const a = rot + (side === 0 ? 1 : -1) * i * angleStep;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const x1 = cx + cos * minR;
          const y1 = cy + sin * minR;
          const x2 = cx + cos * (minR + bl);
          const y2 = cy + sin * (minR + bl);
          const g = ctx.createLinearGradient(x1, y1, x2, y2);
          g.addColorStop(0, `hsla(${hue} ${sat}% 50% / 0.9)`);
          g.addColorStop(0.5, `hsla(${(hue + 30) % 360} ${sat}% 60% / 0.8)`);
          g.addColorStop(1, `hsla(${(hue + 60) % 360} ${sat}% 70% / 0.3)`);
          ctx.strokeStyle = g;
          if (glowOn) {
            ctx.shadowBlur = 12;
            ctx.shadowColor = `hsla(${hue} ${sat}% 55% / 0.6)`;
          }
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          if (pl > bl + 2) {
            ctx.fillStyle = `hsla(${(hue + 40) % 360} ${sat}% 75% / 0.8)`;
            ctx.beginPath();
            ctx.arc(cx + cos * (minR + pl), cy + sin * (minR + pl), 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.shadowBlur = 0;

      // rotating dashed outer ring
      ctx.strokeStyle = `hsla(${themedHue % 360} ${sat}% 50% / ${0.1 + trebleN * 0.15})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 8]);
      ctx.lineDashOffset = -time * 0.03;
      ctx.beginPath();
      ctx.arc(cx, cy, minR + maxBL + 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    renderWave({ bins, energy, intensity, sat, baseHue, themedHue }) {
      const ctx = this.ctx;
      const points = clampInt(this.settings.barDensity || 72, 24, 144);
      const spectrumCap = Math.floor(bins.length * 0.92);
      const amp = this.maxBarHeight * 0.62 * intensity;
      const startX = Math.floor(this.width * 0.05);
      const step = (this.width * 0.9) / (points - 1);

      const xs = new Float32Array(points);
      const ys = new Float32Array(points);
      for (let i = 0; i < points; i += 1) {
        const idx = this.settings.mirror ? Math.min(Math.min(i, points - 1 - i) * 2, points - 1) : i;
        const sample = sampleBucket(bins, idx, points, spectrumCap);
        const eased = (sample / 255) ** 1.7;
        xs[i] = startX + i * step;
        ys[i] = this.baseline - (3 + eased * amp);
      }

      const tracePath = (flip) => {
        ctx.beginPath();
        const y0 = flip ? this.baseline + (this.baseline - ys[0]) * 0.35 : ys[0];
        ctx.moveTo(xs[0], y0);
        for (let i = 1; i < points; i += 1) {
          const y = flip ? this.baseline + (this.baseline - ys[i]) * 0.35 : ys[i];
          const yPrev = flip ? this.baseline + (this.baseline - ys[i - 1]) * 0.35 : ys[i - 1];
          const mx = (xs[i - 1] + xs[i]) / 2;
          ctx.quadraticCurveTo(xs[i - 1], yPrev, mx, (yPrev + y) / 2);
        }
        ctx.lineTo(xs[points - 1], flip ? this.baseline + (this.baseline - ys[points - 1]) * 0.35 : ys[points - 1]);
      };

      // soft fill under the curve
      tracePath(false);
      ctx.lineTo(xs[points - 1], this.baseline);
      ctx.lineTo(xs[0], this.baseline);
      ctx.closePath();
      ctx.fillStyle = `hsla(${baseHue % 360} ${sat}% ${this.theme.barLow}% / 0.18)`;
      ctx.fill();

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // wide halo stroke + thin bright stroke
      tracePath(false);
      ctx.strokeStyle = `hsla(${baseHue % 360} ${sat}% ${this.theme.barMid}% / ${0.2 + energy * 0.2})`;
      ctx.lineWidth = 6;
      ctx.stroke();
      tracePath(false);
      ctx.strokeStyle = `hsla(${(baseHue + this.theme.hueRange * 0.3) % 360} ${sat}% ${this.theme.barTop}% / 0.95)`;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (this.settings.reflection) {
        tracePath(true);
        ctx.strokeStyle = `hsla(${baseHue % 360} ${sat}% ${this.theme.barMid}% / ${this.theme.reflectionAlpha * 2})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      this.drawBaselineLine(energy, sat, themedHue);
    }

    drawBeatFx(cx, cy, sat) {
      const ctx = this.ctx;
      const glowOn = clampNumber(this.settings.glow, 0, 1.8) > 0.25;
      const r0 = Math.min(this.width, this.height) * 0.12;
      const s = (this.beatDt || 16.7) / 16.7;   // motion per 60Hz-equivalent frame

      for (let i = this.rings.length - 1; i >= 0; i -= 1) {
        const rp = this.rings[i];
        rp.r += rp.speed * s;
        rp.a -= 0.015 * s;
        if (rp.a <= 0) {
          this.rings.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = `hsla(${rp.hue % 360} ${sat}% 60% / ${rp.a})`;
        ctx.lineWidth = 2;
        if (glowOn) {
          ctx.shadowBlur = 15;
          ctx.shadowColor = `hsla(${rp.hue % 360} ${sat}% 60% / ${rp.a})`;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r0 + rp.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;

      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.x += p.vx * s;
        p.y += p.vy * s;
        p.vx *= 1 - 0.03 * s;
        p.vy *= 1 - 0.03 * s;
        p.life -= 0.012 * s;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `hsla(${p.hue % 360} ${sat}% 60% / ${p.life})`;
        if (glowOn) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = `hsla(${p.hue % 360} ${sat}% 60% / ${p.life})`;
        }
        ctx.beginPath();
        ctx.arc(cx + p.x, cy + p.y, p.size + p.life * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    }

    // screen-edge bloom so a beat reads even when the bars are already dancing
    drawBeatFlash(beat, sat, themedHue) {
      const gn = Math.min(1.5, clampNumber(this.settings.glow, 0, 1.8) / 0.9);
      if (gn <= 0) return;
      const ctx = this.ctx;
      const cy = Math.floor(this.height * 0.5);
      const r = Math.max(this.width, this.height) * 0.75;
      const g = ctx.createRadialGradient(this.centerX, cy, r * 0.32, this.centerX, cy, r);
      g.addColorStop(0, `hsla(${themedHue % 360} ${sat}% 62% / 0)`);
      g.addColorStop(1, `hsla(${themedHue % 360} ${sat}% 62% / ${beat * 0.22 * gn})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    drawBaselineLine(energy, sat, themedHue) {
      const beat = this.pulse;
      this.ctx.strokeStyle = `hsla(${themedHue % 360} ${sat}% ${74 + beat * 20}% / ${Math.min(1, 0.35 + energy * 0.4 + beat * 0.5)})`;
      this.ctx.lineWidth = 1.5 + beat * 3.5;
      if (beat > 0.01 && clampNumber(this.settings.glow, 0, 1.8) > 0.25) {
        this.ctx.shadowBlur = beat * 22;
        this.ctx.shadowColor = `hsla(${themedHue % 360} ${sat}% 70% / ${beat})`;
      }
      this.ctx.beginPath();
      this.ctx.moveTo(0, this.baseline + 1);
      this.ctx.lineTo(this.width, this.baseline + 1);
      this.ctx.stroke();
      this.ctx.shadowBlur = 0;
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
      // YT Music holds its own MediaElementSource (loudness normalization) — element mode always throws
      host === "music.youtube.com" ||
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
        console.warn(`[WaveFlare] Audio graph failed (${err?.name || "Error"}: ${err?.message || err}) — falling back to tab capture if allowed`);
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
