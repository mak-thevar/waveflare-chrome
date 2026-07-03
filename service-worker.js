import "./config.js";
import "./analytics.js";

const OFFSCREEN_PATH = "offscreen/offscreen.html";
const OFFSCREEN_URL = chrome.runtime.getURL(OFFSCREEN_PATH);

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

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    self.Analytics.install();
  }
  const current = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  await chrome.storage.sync.set({ ...DEFAULT_SETTINGS, ...current });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "WAVEFLARE_TOGGLE", source: "action" });
  } catch {
    // no content script on restricted pages
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return;

  if (message.type === "WAVEFLARE_ANALYTICS") {
    if (self.Analytics) self.Analytics[message.event]?.(...(message.params || []));
    return;
  }

  if (message.type === "WAVEFLARE_CAPTURE_START") {
    const tabId = message.tabId || sender?.tab?.id;
    void startCaptureFlow(tabId, message.settings)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }

  if (message.type === "WAVEFLARE_CAPTURE_STOP") {
    const tabId = message.tabId || sender?.tab?.id;
    void stopCaptureFlow(tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }

  if (message.type === "OFFSCREEN_CAPTURE_DATA") {
    if (message.tabId) {
      void chrome.tabs.sendMessage(message.tabId, {
        type: "WAVEFLARE_CAPTURE_DATA",
        bins: message.bins || []
      }).catch(() => {});
    }
    return;
  }

  if (message.type === "OFFSCREEN_CAPTURE_STOPPED") {
    if (message.tabId) {
      void chrome.tabs.sendMessage(message.tabId, {
        type: "WAVEFLARE_CAPTURE_STOPPED",
        reason: message.reason || "stopped"
      }).catch(() => {});
    }
    return;
  }
});

async function startCaptureFlow(tabId, settings) {
  if (!tabId) throw new Error("Missing tabId");
  await ensureOffscreenDocument();

  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  await chrome.runtime.sendMessage({
    type: "OFFSCREEN_CAPTURE_START",
    tabId,
    streamId,
    settings
  });
}

async function stopCaptureFlow(tabId) {
  if (!tabId) return;
  await ensureOffscreenDocument();
  await chrome.runtime.sendMessage({
    type: "OFFSCREEN_CAPTURE_STOP",
    tabId
  });
}

async function ensureOffscreenDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [OFFSCREEN_URL]
  });

  if (contexts.length > 0) {
    return;
  }

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ["USER_MEDIA", "AUDIO_PLAYBACK"],
    justification: "WaveFlare tab audio capture fallback"
  });
}
