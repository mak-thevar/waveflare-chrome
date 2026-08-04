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

// A preset is a shortcut that sets these slider values when selected.
const PRESETS = {
  balanced: { glow: 0.9, intensity: 1, smoothing: 0.82, barDensity: 72 },
  cinematic: { glow: 1.4, intensity: 1.15, smoothing: 0.9, barDensity: 96 },
  punch: { glow: 0.55, intensity: 1.6, smoothing: 0.7, barDensity: 48 }
};
let lastSaved = { ...DEFAULT_SETTINGS };

const refs = {
  statusPill: document.getElementById("status-pill"),
  toggleBtn: document.getElementById("toggle-btn"),
  openOptions: document.getElementById("open-options"),
  theme: document.getElementById("theme"),
  preset: document.getElementById("preset"),
  allowCaptureFallback: document.getElementById("allowCaptureFallback"),
  mirror: document.getElementById("mirror"),
  reflection: document.getElementById("reflection"),
  blackout: document.getElementById("blackout"),
  shape: document.getElementById("shape"),
  beatPulse: document.getElementById("beatPulse"),
  barDensity: document.getElementById("barDensity"),
  intensity: document.getElementById("intensity"),
  glow: document.getElementById("glow"),
  yPosition: document.getElementById("yPosition"),
  densityValue: document.getElementById("density-value"),
  intensityValue: document.getElementById("intensity-value"),
  glowValue: document.getElementById("glow-value"),
  yPositionValue: document.getElementById("yPosition-value")
};

function mergeSettings(stored) {
  return { ...DEFAULT_SETTINGS, ...(stored || {}) };
}

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return mergeSettings(stored);
}

async function setSettings(next) {
  await chrome.storage.sync.set(next);
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id || null;
}

async function sendToActiveTab(message) {
  const tabId = await getActiveTabId();
  if (!tabId) return null;
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    return null;
  }
}

function renderValues(settings) {
  refs.theme.value = settings.theme;
  refs.preset.value = settings.preset;
  refs.allowCaptureFallback.checked = !!settings.allowCaptureFallback;
  refs.mirror.checked = !!settings.mirror;
  refs.reflection.checked = !!settings.reflection;
  refs.blackout.checked = !!settings.blackout;
  refs.shape.value = settings.shape || "bars";
  refs.beatPulse.checked = !!settings.beatPulse;

  refs.barDensity.value = String(settings.barDensity);
  refs.intensity.value = String(settings.intensity);
  refs.glow.value = String(settings.glow);
  refs.yPosition.value = String(settings.yPosition);

  refs.densityValue.textContent = String(settings.barDensity);
  refs.intensityValue.textContent = Number(settings.intensity).toFixed(2);
  refs.glowValue.textContent = Number(settings.glow).toFixed(2);
  refs.yPositionValue.textContent = `${Number(settings.yPosition).toFixed(0)}%`;
}

function renderStatus(status) {
  const running = !!status?.running;
  refs.statusPill.textContent = running ? `Live • ${status.mode || "unknown"}` : "Idle";
  refs.statusPill.classList.toggle("live", running);
  refs.statusPill.classList.toggle("idle", !running);
  refs.toggleBtn.textContent = running ? "Stop Visualizer" : "Start Visualizer";
}

function readUi() {
  return {
    theme: refs.theme.value,
    preset: refs.preset.value,
    allowCaptureFallback: refs.allowCaptureFallback.checked,
    mirror: refs.mirror.checked,
    reflection: refs.reflection.checked,
    blackout: refs.blackout.checked,
    shape: refs.shape.value,
    beatPulse: refs.beatPulse.checked,
    beatSensitivity: lastSaved.beatSensitivity,
    barDensity: Number(refs.barDensity.value),
    intensity: Number(refs.intensity.value),
    glow: Number(refs.glow.value),
    smoothing: lastSaved.smoothing,
    yPosition: Number(refs.yPosition.value)
  };
}

async function save({ persist }) {
  const merged = mergeSettings(readUi());

  refs.densityValue.textContent = String(merged.barDensity);
  refs.intensityValue.textContent = Number(merged.intensity).toFixed(2);
  refs.glowValue.textContent = Number(merged.glow).toFixed(2);
  refs.yPositionValue.textContent = `${Number(merged.yPosition).toFixed(0)}%`;

  if (persist) {
    try {
      lastSaved = merged;
      await setSettings(merged);
      track("setting_changed", merged.theme, merged.preset);
    } catch (error) {
      console.warn("[WaveFlare] Settings save throttled by Chrome quota", error);
    }
  }

  const tabId = await getActiveTabId();
  await sendToActiveTab({ type: "WAVEFLARE_SETTINGS_CHANGED", settings: merged, tabId });
}

// Selecting a preset applies its slider values, then saves.
function applyPreset(name) {
  const preset = PRESETS[name] || PRESETS.balanced;
  refs.barDensity.value = String(preset.barDensity);
  refs.intensity.value = String(preset.intensity);
  refs.glow.value = String(preset.glow);
  lastSaved.smoothing = preset.smoothing;
}

async function refresh() {
  const [settings, status] = await Promise.all([
    getSettings(),
    sendToActiveTab({ type: "WAVEFLARE_STATUS" })
  ]);
  lastSaved = settings;
  renderValues(settings);
  renderStatus(status || { running: false });
}

refs.toggleBtn.addEventListener("click", async () => {
  const tabId = await getActiveTabId();
  const result = await sendToActiveTab({ type: "WAVEFLARE_TOGGLE", source: "popup", tabId });
  renderStatus(result || { running: false });
});

refs.openOptions.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refs.reportBug = document.getElementById("report-bug");
refs.reportBug.addEventListener("click", async () => {
  const manifest = chrome.runtime.getManifest();
  const tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const site = tab?.url ? new URL(tab.url).hostname : "unknown";
  const diagnostics = [
    `WaveFlare v${manifest.version}`,
    `Site: ${site}`,
    `Browser: ${navigator.userAgent}`,
    `Platform: ${navigator.platform}`
  ].join(" | ");
  const url = `https://mak-thevar.dev/contact?subject=${encodeURIComponent("WaveFlare bug report")}&meta=${encodeURIComponent(diagnostics)}`;
  chrome.tabs.create({ url });
});

refs.preset.addEventListener("change", () => {
  applyPreset(refs.preset.value);
  void save({ persist: true });
});

// Manual slider changes switch preset label to "balanced" is confusing; leave preset as-is.
for (const key of ["theme", "allowCaptureFallback", "mirror", "reflection", "blackout", "shape", "beatPulse"]) {
  refs[key].addEventListener("change", () => {
    void save({ persist: true });
  });
}

for (const key of ["barDensity", "intensity", "glow", "yPosition"]) {
  refs[key].addEventListener("input", () => {
    void save({ persist: false });
  });
  refs[key].addEventListener("change", () => {
    void save({ persist: true });
  });
}

void refresh();
