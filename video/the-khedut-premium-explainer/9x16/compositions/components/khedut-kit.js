/* THE KHEDUT — Reusable Deterministic Motion & Particle Components */
window.KhedutKit = (function () {
  function seededRandom(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  /**
   * Populate deterministic floating emerald particles and animate them cleanly inside GSAP.
   * Zero Math.random() so every seek/render frame is 100% deterministic.
   */
  function mountParticles(containerSelector, tl, opts) {
    const el = document.querySelector(containerSelector);
    if (!el) return;
    const count = (opts && opts.count) || 24;
    const dur = (opts && opts.duration) || 8.0;
    const w = (opts && opts.width) || 1920;
    const h = (opts && opts.height) || 1080;

    for (let i = 0; i < count; i++) {
      const p = document.createElement("div");
      p.className = "kh-particle";
      const size = 4 + Math.round(seededRandom(i + 1) * 10);
      const startX = Math.round(seededRandom(i * 3 + 7) * w);
      const startY = Math.round(seededRandom(i * 5 + 11) * h);
      const dx = (seededRandom(i * 7 + 13) - 0.5) * 160;
      const dy = -60 - seededRandom(i * 11 + 17) * 160;
      const baseOp = 0.16 + seededRandom(i * 13 + 19) * 0.48;

      p.style.width = size + "px";
      p.style.height = size + "px";
      p.style.left = startX + "px";
      p.style.top = startY + "px";
      el.appendChild(p);

      tl.fromTo(
        p,
        { x: 0, y: 0, opacity: baseOp * 0.45, scale: 0.7 },
        { x: dx, y: dy, opacity: baseOp, scale: 1.15, duration: dur, ease: "none" },
        0
      );
    }
  }

  /**
   * Subtle animated telemetry equalizer wave bars inside glass UI panels.
   */
  function animateEqBars(selector, tl, startT, durationS) {
    const bars = document.querySelectorAll(selector);
    bars.forEach((bar, i) => {
      const low = 0.25 + seededRandom(i + 2) * 0.35;
      const high = 0.75 + seededRandom(i + 9) * 0.25;
      tl.fromTo(
        bar,
        { scaleY: low },
        {
          scaleY: high,
          duration: 0.35 + seededRandom(i + 4) * 0.25,
          repeat: Math.max(1, Math.floor(durationS / 0.5)),
          yoyo: true,
          ease: "sine.inOut",
        },
        startT
      );
    });
  }

  return {
    mountParticles,
    animateEqBars,
  };
})();
