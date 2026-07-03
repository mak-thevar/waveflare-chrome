(function () {
  "use strict";
  if (window.__waveFlareHooked) return;
  window.__waveFlareHooked = true;

  var binCount = window.__waveFlareBinCount || 144;

  var OrigAC = window.AudioContext || window.webkitAudioContext;
  if (!OrigAC) return;

  var origConnect = AudioNode.prototype.connect;
  var analyserNode = null;
  var freqData = null;
  var frameId = 0;

  AudioNode.prototype.connect = function (dest, outIdx, inIdx) {
    if (dest === this.context.destination && this !== analyserNode) {
      if (!analyserNode || analyserNode.context !== this.context) {
        analyserNode = this.context.createAnalyser();
        analyserNode.fftSize = 2048;
        analyserNode.smoothingTimeConstant = 0.82;
        analyserNode.minDecibels = -95;
        analyserNode.maxDecibels = -18;
        freqData = new Uint8Array(analyserNode.frequencyBinCount);
        origConnect.call(analyserNode, this.context.destination);
      }
      return origConnect.call(this, analyserNode, outIdx, inIdx);
    }
    return origConnect.call(this, dest, outIdx, inIdx);
  };

  function sendFrame() {
    if (analyserNode && freqData) {
      analyserNode.getByteFrequencyData(freqData);
      var bins = [];
      var span = freqData.length / binCount;
      for (var i = 0; i < binCount; i++) {
        var s = Math.floor(i * span);
        var e = Math.max(s + 1, Math.floor((i + 1) * span));
        var mx = 0;
        for (var j = s; j < e; j++) {
          var v = freqData[j];
          if (v > mx) mx = v;
        }
        bins.push(mx);
      }
      window.postMessage({ type: "WAVEFLARE_WEBAUDIO_DATA", bins: bins }, "*");
    }
    frameId = requestAnimationFrame(sendFrame);
  }

  window.addEventListener("message", function (e) {
    if (e.data && e.data.type === "WAVEFLARE_WEBAUDIO_STOP") {
      cancelAnimationFrame(frameId);
      window.__waveFlareHooked = false;
    }
  });

  frameId = requestAnimationFrame(sendFrame);
})();
