// cursor-fx.js — lightweight music-themed cursor glow + occasional wave ripples.
// One rAF-throttled pointer handler; ripples are distance-gated so they stay cheap.

(function () {
  const glow = document.getElementById("cursor-glow");
  if (!glow) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let x = -9999;
  let y = -9999;
  let pending = false;
  let lastRippleX = 0;
  let lastRippleY = 0;

  const RIPPLE_MIN_DIST = 90; // px of travel between ripples
  const RIPPLE_MAX = 4;       // hard cap on simultaneous ripples
  let liveRipples = 0;

  function apply() {
    pending = false;
    glow.style.setProperty("--gx", `${x}px`);
    glow.style.setProperty("--gy", `${y}px`);
  }

  function maybeRipple() {
    if (reduced) return;
    if (liveRipples >= RIPPLE_MAX) return;
    const dx = x - lastRippleX;
    const dy = y - lastRippleY;
    if (dx * dx + dy * dy < RIPPLE_MIN_DIST * RIPPLE_MIN_DIST) return;

    lastRippleX = x;
    lastRippleY = y;

    const ripple = document.createElement("div");
    ripple.className = "wave-ripple";
    const size = 60;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.setProperty("--rx", `${x - size / 2}px`);
    ripple.style.setProperty("--ry", `${y - size / 2}px`);
    document.body.appendChild(ripple);
    liveRipples += 1;
    ripple.addEventListener("animationend", () => {
      ripple.remove();
      liveRipples -= 1;
    });
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      x = e.clientX;
      y = e.clientY;
      if (!pending) {
        pending = true;
        requestAnimationFrame(apply);
      }
      maybeRipple();
    },
    { passive: true }
  );

  window.addEventListener("pointerleave", () => {
    glow.style.opacity = "0";
  });
  window.addEventListener("pointerenter", () => {
    glow.style.opacity = "";
  });
})();
