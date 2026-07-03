// analytics.js — lightweight GA4 Measurement Protocol client.
// Credentials come from config.js (self.__WAVEFLARE_ENV), which is populated at
// package time by CI. While placeholders are present, analytics stays disabled.

const ENV = (self.__WAVEFLARE_ENV || {});
const GA_ID = ENV.GA_ID || "";
const GA_SECRET = ENV.GA_SECRET || "";

let clientId = null;

async function getClientId() {
  if (clientId) return clientId;
  const stored = await chrome.storage.local.get("analytics_client_id");
  clientId = stored.analytics_client_id;
  if (!clientId) {
    clientId = crypto.randomUUID();
    await chrome.storage.local.set({ analytics_client_id: clientId });
  }
  return clientId;
}

function disabled() {
  // Disabled until CI injects real values (placeholders start with "__").
  return !GA_ID || GA_ID.startsWith("__") || !GA_SECRET || GA_SECRET.startsWith("__");
}

async function sendEvent(name, params = {}) {
  if (disabled()) return;
  try {
    const cid = await getClientId();
    const body = {
      client_id: cid,
      events: [
        {
          name,
          params: {
            ...params,
            extension_version: chrome.runtime.getManifest().version,
            platform: navigator.platform || "unknown"
          }
        }
      ]
    };
    await fetch(
      `https://www.google-analytics.com/mp/collect?measurement_id=${GA_ID}&api_secret=${GA_SECRET}`,
      { method: "POST", body: JSON.stringify(body) }
    );
  } catch {
    // analytics must never break the extension
  }
}

// Public API
const Analytics = {
  install()             { sendEvent("extension_install"); },
  uninstall()           { sendEvent("extension_uninstall"); },
  start(mode)           { sendEvent("visualizer_start", { mode }); },
  stop(mode)            { sendEvent("visualizer_stop", { mode }); },
  setting_changed(theme, preset) {
    sendEvent("setting_changed", { theme, preset });
  },
  capture_fallback()    { sendEvent("capture_fallback_used"); },
  capture_failed(cause) { sendEvent("capture_failed", { cause }); },
  error(context)        { sendEvent("error", { context }); }
};

// No export needed — attaches to self in service worker context
self.Analytics = Analytics;
