"use strict";

// Lightweight 2D visual layer shared by the landing page, auth page, workspace
// and admin portal. Uses Canvas 2D directly (no external image/CDN dependency)
// and respects prefers-reduced-motion, tab visibility and viewport visibility.
(function initUsadEffects() {
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const THEME_KEYS = ["--brand", "--brand-2", "--accent", "--muted"];
  const FALLBACK_COLORS = {
    "--brand": "#2877f5",
    "--brand-2": "#635bff",
    "--accent": "#0fb98e",
    "--muted": "#5b6f9e"
  };
  let palette = null;

  function hexToRgb(hex) {
    const value = String(hex || "").trim().replace("#", "");
    if (/^[0-9a-f]{3}$/i.test(value)) {
      return [
        parseInt(value[0] + value[0], 16),
        parseInt(value[1] + value[1], 16),
        parseInt(value[2] + value[2], 16)
      ];
    }
    if (/^[0-9a-f]{6}$/i.test(value)) {
      return [
        parseInt(value.slice(0, 2), 16),
        parseInt(value.slice(2, 4), 16),
        parseInt(value.slice(4, 6), 16)
      ];
    }
    return null;
  }

  function readPalette() {
    if (palette) return palette;
    const styles = getComputedStyle(document.documentElement);
    palette = {};
    for (const key of THEME_KEYS) {
      const raw = styles.getPropertyValue(key).trim() || FALLBACK_COLORS[key];
      palette[key] = hexToRgb(raw) || hexToRgb(FALLBACK_COLORS[key]);
    }
    return palette;
  }

  function rgba(rgb, alpha) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
  }

  if (window.MutationObserver) {
    new MutationObserver(() => {
      palette = null;
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  function createScene(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const variant = canvas.dataset.effects || "hero";
    const density = { hero: 19000, auth: 21000, dashboard: 26000, subtle: 32000 }[variant] || 21000;
    const state = {
      width: 0,
      height: 0,
      dpr: 1,
      particles: [],
      pointer: { x: 0, y: 0, tx: 0, ty: 0 },
      running: false,
      visible: true,
      raf: 0,
      time: 0
    };

    function makeParticles() {
      const count = Math.max(12, Math.min(56, Math.round((state.width * state.height) / density)));
      state.particles = Array.from({ length: count }, (_, index) => ({
        x: Math.random() * state.width,
        y: Math.random() * state.height,
        vx: (Math.random() - 0.5) * 0.32,
        vy: (Math.random() - 0.5) * 0.32,
        r: 1.1 + Math.random() * 2.2,
        color: index % 5 === 0 ? "--accent" : index % 2 === 0 ? "--brand" : "--brand-2",
        phase: Math.random() * Math.PI * 2
      }));
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const cssWidth = Math.max(1, Math.round(rect.width || canvas.clientWidth || 1));
      const cssHeight = Math.max(1, Math.round(rect.height || canvas.clientHeight || 1));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cssWidth === state.width && cssHeight === state.height && dpr === state.dpr) return;
      state.width = cssWidth;
      state.height = cssHeight;
      state.dpr = dpr;
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      makeParticles();
      if (reduceMotion) draw(0);
    }

    function drawWave(colors, t) {
      const { width, height } = state;
      for (let line = 0; line < 3; line += 1) {
        ctx.beginPath();
        const baseY = height * (0.68 + line * 0.055);
        for (let x = -20; x <= width + 20; x += 24) {
          const wave =
            Math.sin(x * 0.006 + t * 0.55 + line * 1.3) * (12 + line * 4) +
            Math.cos(x * 0.011 - t * 0.4 + line) * 6;
          const y = baseY + wave;
          if (x === -20) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(line === 1 ? colors["--brand-2"] : colors["--brand"], 0.16 - line * 0.03);
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    function draw(t) {
      const colors = readPalette();
      const { width, height } = state;
      ctx.clearRect(0, 0, width, height);
      if (width < 2 || height < 2) return;

      state.pointer.x += (state.pointer.tx - state.pointer.x) * 0.06;
      state.pointer.y += (state.pointer.ty - state.pointer.y) * 0.06;
      const offsetX = state.pointer.x * 10;
      const offsetY = state.pointer.y * 8;

      if (variant === "hero" || variant === "dashboard") drawWave(colors, t);

      for (const particle of state.particles) {
        if (!reduceMotion) {
          particle.x += particle.vx;
          particle.y += particle.vy;
          if (particle.x < -20) particle.x = width + 20;
          if (particle.x > width + 20) particle.x = -20;
          if (particle.y < -20) particle.y = height + 20;
          if (particle.y > height + 20) particle.y = -20;
        }
      }

      const maxDistance = Math.min(170, Math.max(110, width * 0.16));
      for (let i = 0; i < state.particles.length; i += 1) {
        const a = state.particles[i];
        const ax = a.x + offsetX * (0.4 + (a.r / 4));
        const ay = a.y + offsetY * (0.4 + (a.r / 4));
        for (let j = i + 1; j < state.particles.length; j += 1) {
          const b = state.particles[j];
          const bx = b.x + offsetX * 0.5;
          const by = b.y + offsetY * 0.5;
          const dx = ax - bx;
          const dy = ay - by;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance > maxDistance) continue;
          const alpha = (1 - distance / maxDistance) * 0.22;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.strokeStyle = rgba(colors[a.color], alpha);
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      for (const particle of state.particles) {
        const px = particle.x + offsetX * (0.4 + (particle.r / 4));
        const py = particle.y + offsetY * (0.4 + (particle.r / 4));
        const pulse = reduceMotion ? 1 : 0.78 + Math.sin(t * 1.4 + particle.phase) * 0.22;
        const color = colors[particle.color];
        const glow = ctx.createRadialGradient(px, py, 0, px, py, particle.r * 6);
        glow.addColorStop(0, rgba(color, 0.42 * pulse));
        glow.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(px, py, particle.r * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(color, 0.78 * pulse);
        ctx.beginPath();
        ctx.arc(px, py, particle.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function loop(timestamp) {
      if (!state.running) return;
      state.time = timestamp * 0.001;
      draw(state.time);
      state.raf = requestAnimationFrame(loop);
    }

    function setRunning(next) {
      const shouldRun = next && !reduceMotion && state.visible && !document.hidden;
      if (shouldRun === state.running) return;
      state.running = shouldRun;
      if (shouldRun) {
        state.raf = requestAnimationFrame(loop);
      } else if (state.raf) {
        cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
    }

    resize();
    if (window.ResizeObserver) {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener("resize", resize);
    }
    if (window.IntersectionObserver) {
      new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            state.visible = entry.isIntersecting;
            setRunning(entry.isIntersecting);
          }
        },
        { threshold: 0 }
      ).observe(canvas);
    } else {
      setRunning(true);
    }
    document.addEventListener("visibilitychange", () => setRunning(state.visible));

    const host = canvas.parentElement || canvas;
    if (!reduceMotion && window.matchMedia("(pointer: fine)").matches) {
      host.addEventListener("pointermove", (event) => {
        const rect = canvas.getBoundingClientRect();
        state.pointer.tx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
        state.pointer.ty = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      });
      host.addEventListener("pointerleave", () => {
        state.pointer.tx = 0;
        state.pointer.ty = 0;
      });
    }

    if (reduceMotion) draw(0);
    return {
      refresh: () => {
        palette = null;
        resize();
        if (reduceMotion) draw(0);
      }
    };
  }

  function initCanvases() {
    document.querySelectorAll("canvas[data-effects]").forEach((canvas) => {
      if (canvas.dataset.effectsReady === "1") return;
      canvas.dataset.effectsReady = "1";
      createScene(canvas);
    });
  }

  function initReveals() {
    const nodes = document.querySelectorAll("[data-reveal]");
    if (!nodes.length) return;
    if (!("IntersectionObserver" in window) || reduceMotion) {
      nodes.forEach((node) => node.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    nodes.forEach((node) => observer.observe(node));
  }

  function initCounters() {
    const counters = document.querySelectorAll("[data-counter]");
    if (!counters.length) return;
    const run = (node) => {
      const target = Number(node.dataset.counter) || 0;
      const suffix = node.dataset.counterSuffix || "";
      const prefix = node.dataset.counterPrefix || "";
      const duration = 900;
      const start = performance.now();
      const step = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        node.textContent = `${prefix}${Math.round(target * eased)}${suffix}`;
        if (progress < 1) requestAnimationFrame(step);
      };
      if (reduceMotion) {
        node.textContent = `${prefix}${target}${suffix}`;
        return;
      }
      requestAnimationFrame(step);
    };
    if (!("IntersectionObserver" in window)) {
      counters.forEach(run);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          run(entry.target);
        }
      },
      { threshold: 0.4 }
    );
    counters.forEach((node) => observer.observe(node));
  }

  function initTilt() {
    if (reduceMotion) return;
    document.querySelectorAll("[data-tilt]").forEach((node) => {
      if (node.dataset.tiltReady === "1") return;
      node.dataset.tiltReady = "1";
      const max = Number(node.dataset.tilt) || 2.2;
      const reset = () => {
        node.style.transform = "";
      };
      node.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse") return;
        const rect = node.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width - 0.5;
        const py = (event.clientY - rect.top) / rect.height - 0.5;
        node.style.transform = `translate(${(-px * 5).toFixed(2)}px, ${(-py * 5).toFixed(2)}px) rotate(${(px * max).toFixed(2)}deg)`;
      });
      node.addEventListener("pointerleave", reset);
    });
  }

  function initNav() {
    const toggle = document.querySelector("[data-nav-toggle]");
    const nav = document.querySelector("[data-site-nav]");
    if (!toggle || !nav) return;
    const close = () => {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    };
    toggle.addEventListener("click", () => {
      const open = !nav.classList.contains("is-open");
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", close));
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 960) close();
    });
  }

  function initAll() {
    initCanvases();
    initReveals();
    initCounters();
    initTilt();
    initNav();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  window.USaDEffects = { initAll, initCanvases, initReveals, initCounters, initTilt, initNav };
})();
