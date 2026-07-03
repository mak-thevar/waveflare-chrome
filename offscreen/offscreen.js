const sessions = new Map();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message?.type) return;

  if (message.type === "OFFSCREEN_CAPTURE_START") {
    void startSession(message.tabId, message.streamId, message.settings)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }

  if (message.type === "OFFSCREEN_CAPTURE_STOP") {
    stopSession(message.tabId, "manual-stop");
    sendResponse({ ok: true });
  }
});

async function startSession(tabId, streamId, settings = {}) {
  if (!tabId || !streamId) throw new Error("Missing capture params");
  stopSession(tabId, "restart");

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });
  } catch (err) {
    console.error("[WaveFlare Offscreen] getUserMedia FAILED:", err.name, err.message);
    throw err;
  }

  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();

  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = clampNumber(settings.smoothing, 0.65, 0.96, 0.82);
  analyser.minDecibels = -95;
  analyser.maxDecibels = -18;

  source.connect(analyser);
  analyser.connect(audioCtx.destination);
  await audioCtx.resume();

  const rawData = new Uint8Array(analyser.frequencyBinCount);
  const binCount = clampInt((settings.barDensity || 72) * 2, 64, 256);

  // rAF does NOT fire in hidden offscreen docs — MUST use setInterval
  const timer = setInterval(() => {
    if (!sessions.has(tabId)) return;
    analyser.getByteFrequencyData(rawData);
    const bins = compressMax(rawData, binCount);
    void chrome.runtime.sendMessage({
      type: "OFFSCREEN_CAPTURE_DATA",
      tabId,
      bins
    });
  }, 33);

  sessions.set(tabId, {
    timer,
    stream,
    source,
    analyser,
    audioCtx
  });
}

function stopSession(tabId, reason = "stopped") {
  const session = sessions.get(tabId);
  if (!session) {
    return;
  }

  clearInterval(session.timer);
  try {
    session.source.disconnect();
    session.analyser.disconnect();
  } catch {
    // ignore node disconnect races
  }

  session.stream.getTracks().forEach((track) => track.stop());
  void session.audioCtx.close().catch(() => {});

  sessions.delete(tabId);

  void chrome.runtime.sendMessage({
    type: "OFFSCREEN_CAPTURE_STOPPED",
    tabId,
    reason
  });
}

function clampInt(value, min, max) {
  return Math.min(max, Math.max(min, value | 0));
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function compressMax(source, bucketCount) {
  const out = new Array(bucketCount);
  const span = source.length / bucketCount;

  for (let i = 0; i < bucketCount; i += 1) {
    const start = Math.floor(i * span);
    const end = Math.max(start + 1, Math.floor((i + 1) * span));
    let max = 0;
    for (let j = start; j < end; j += 1) {
      const value = source[j];
      if (value > max) max = value;
    }
    out[i] = max;
  }

  return out;
}

self.addEventListener("unload", () => {
  [...sessions.keys()].forEach((tabId) => stopSession(tabId, "offscreen-unload"));
});
