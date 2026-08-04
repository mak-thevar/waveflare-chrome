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

const refs = {
  theme: document.getElementById("theme"),
  preset: document.getElementById("preset"),
  allowCaptureFallback: document.getElementById("allowCaptureFallback"),
  mirror: document.getElementById("mirror"),
  reflection: document.getElementById("reflection"),
  blackout: document.getElementById("blackout"),
  shape: document.getElementById("shape"),
  beatPulse: document.getElementById("beatPulse"),
  beatSensitivity: document.getElementById("beatSensitivity"),
  barDensity: document.getElementById("barDensity"),
  intensity: document.getElementById("intensity"),
  glow: document.getElementById("glow"),
  smoothing: document.getElementById("smoothing"),
  yPosition: document.getElementById("yPosition"),
  status: document.getElementById("save-status"),
  reset: document.getElementById("reset"),
  valueBarDensity: document.getElementById("barDensity-value"),
  valueIntensity: document.getElementById("intensity-value"),
  valueGlow: document.getElementById("glow-value"),
  valueSmoothing: document.getElementById("smoothing-value"),
  valueYPosition: document.getElementById("yPosition-value"),
  valueBeatSensitivity: document.getElementById("beatSensitivity-value")
};

let statusTimer = 0;

function mergeSettings(stored) {
  return { ...DEFAULT_SETTINGS, ...(stored || {}) };
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return mergeSettings(stored);
}

function applyValues(settings) {
  refs.theme.value = settings.theme;
  refs.preset.value = settings.preset;
  refs.allowCaptureFallback.checked = !!settings.allowCaptureFallback;
  refs.mirror.checked = !!settings.mirror;
  refs.reflection.checked = !!settings.reflection;
  refs.blackout.checked = !!settings.blackout;
  refs.shape.value = settings.shape || "bars";
  refs.beatPulse.checked = !!settings.beatPulse;
  refs.beatSensitivity.value = String(settings.beatSensitivity);
  refs.barDensity.value = String(settings.barDensity);
  refs.intensity.value = String(settings.intensity);
  refs.glow.value = String(settings.glow);
  refs.smoothing.value = String(settings.smoothing);
  refs.yPosition.value = String(settings.yPosition);

  refs.valueBarDensity.textContent = String(settings.barDensity);
  refs.valueIntensity.textContent = Number(settings.intensity).toFixed(2);
  refs.valueGlow.textContent = Number(settings.glow).toFixed(2);
  refs.valueSmoothing.textContent = Number(settings.smoothing).toFixed(2);
  refs.valueYPosition.textContent = `${Number(settings.yPosition).toFixed(0)}%`;
  refs.valueBeatSensitivity.textContent = Number(settings.beatSensitivity).toFixed(2);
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
    beatSensitivity: Number(refs.beatSensitivity.value),
    barDensity: Number(refs.barDensity.value),
    intensity: Number(refs.intensity.value),
    glow: Number(refs.glow.value),
    smoothing: Number(refs.smoothing.value),
    yPosition: Number(refs.yPosition.value)
  };
}

function setSavedStatus(text = "Saved") {
  refs.status.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    refs.status.textContent = "Saved";
  }, 1200);
}

// Selecting a preset applies its slider values.
function applyPreset(name) {
  const preset = PRESETS[name] || PRESETS.balanced;
  refs.barDensity.value = String(preset.barDensity);
  refs.intensity.value = String(preset.intensity);
  refs.glow.value = String(preset.glow);
  refs.smoothing.value = String(preset.smoothing);
}

async function broadcast(merged) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map((tab) =>
      chrome.tabs
        .sendMessage(tab.id, { type: "WAVEFLARE_SETTINGS_CHANGED", settings: merged, tabId: tab.id })
        .catch(() => null)
    )
  );
}

async function saveAndBroadcast({ persist }) {
  const merged = mergeSettings(readUi());

  if (persist) {
    try {
      await chrome.storage.sync.set(merged);
      track("setting_changed", merged.theme, merged.preset);
    } catch (error) {
      console.warn("[WaveFlare] Settings save throttled by Chrome quota", error);
    }
  }

  applyValues(merged);
  setSavedStatus(persist ? "Saved" : "Preview");
  await broadcast(merged);
}

refs.preset.addEventListener("change", () => {
  applyPreset(refs.preset.value);
  void saveAndBroadcast({ persist: true });
});

for (const key of ["theme", "allowCaptureFallback", "mirror", "reflection", "blackout", "shape", "beatPulse"]) {
  refs[key].addEventListener("change", () => {
    void saveAndBroadcast({ persist: true });
  });
}

for (const key of ["barDensity", "intensity", "glow", "smoothing", "yPosition", "beatSensitivity"]) {
  refs[key].addEventListener("input", () => {
    void saveAndBroadcast({ persist: false });
  });
  refs[key].addEventListener("change", () => {
    void saveAndBroadcast({ persist: true });
  });
}

refs.reset.addEventListener("click", async () => {
  try {
    await chrome.storage.sync.set(DEFAULT_SETTINGS);
  } catch (error) {
    console.warn("[WaveFlare] Settings save throttled by Chrome quota", error);
  }
  applyValues(DEFAULT_SETTINGS);
  setSavedStatus("Defaults restored");
  await broadcast(DEFAULT_SETTINGS);
});

void (async () => {
  const versionEl = document.getElementById("brand-version");
  const version = chrome.runtime.getManifest().version;
  if (versionEl) versionEl.textContent = version;

  const reportBug = document.getElementById("options-report-bug");
  if (reportBug) {
    reportBug.addEventListener("click", (e) => {
      e.preventDefault();
      const diagnostics = [
        `WaveFlare v${version}`,
        `Browser: ${navigator.userAgent}`,
        `Platform: ${navigator.platform}`
      ].join(" | ");
      const url = `https://mak-thevar.dev/contact?subject=${encodeURIComponent("WaveFlare bug report")}&meta=${encodeURIComponent(diagnostics)}`;
      window.open(url, "_blank", "noopener");
    });
  }

  const settings = await loadSettings();
  applyValues(settings);
})();
