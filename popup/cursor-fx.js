// cursor-fx.js — subtle music-themed cursor glow for the compact popup.
// Smaller/lighter than the options-page version; ripples disabled to keep it calm.

(function () {
  const glow = document.getElementById("cursor-glow");
  if (!glow) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;

  let x = -9999;
  let y = -9999;
  let pending = false;

  function apply() {
    pending = false;
    glow.style.setProperty("--gx", `${x}px`);
    glow.style.setProperty("--gy", `${y}px`);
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
    },
    { passive: true }
  );

  window.addEventListener("pointerleave", () => { glow.style.opacity = "0"; });
  window.addEventListener("pointerenter", () => { glow.style.opacity = ""; });
})();
