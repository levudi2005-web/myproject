// Background artboard + ruler renderer for Vector Studio (plain 2D canvas).
// Runs underneath/over the Fabric canvas and follows the shared viewport transform.

const RULER_SIZE = 22;

function cssVar(name, fallback) {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

function prepareCanvas(canvas, width, height) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

function drawChecker(ctx, x, y, w, h, size = 10) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#eef2fb";
  for (let row = 0; row * size < h; row += 1) {
    for (let col = 0; col * size < w; col += 1) {
      if ((row + col) % 2 === 0) ctx.fillRect(x + col * size, y + row * size, size, size);
    }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function renderArtboardLayer(bgCanvas, width, height, scene, vpt) {
  const ctx = prepareCanvas(bgCanvas, width, height);
  if (!ctx || !scene) return;
  const zoom = vpt[0] || 1;
  const line = cssVar("--line", "#e4ebff");
  const brand = cssVar("--brand", "#2877f5");
  const muted = cssVar("--muted", "#596b9e");
  const surface = cssVar("--surface", "#ffffff");
  const shadow = "rgba(16, 31, 104, 0.14)";
  const settings = scene.settings || {};
  for (const artboard of scene.artboards || []) {
    const sx = artboard.x * zoom + vpt[4];
    const sy = artboard.y * zoom + vpt[5];
    const sw = artboard.w * zoom;
    const sh = artboard.h * zoom;
    if (sx > width + 40 || sy > height + 40 || sx + sw < -40 || sy + sh < -40) continue;
    const active = artboard.id === scene.activeArtboardId;
    ctx.save();
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    if (artboard.background === "transparent") {
      drawChecker(ctx, sx, sy, sw, sh, 10);
    } else {
      ctx.fillStyle = artboard.background || "#ffffff";
      ctx.fillRect(sx, sy, sw, sh);
    }
    ctx.restore();
    ctx.lineWidth = active ? 2 : 1;
    ctx.strokeStyle = active ? brand : line;
    ctx.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.round(sw), Math.round(sh));
    const label = artboard.name || "Artboard";
    ctx.font = '600 11px "Barlow Semi Condensed", sans-serif';
    const textWidth = ctx.measureText(label).width;
    const badgeY = sy - 20;
    if (badgeY > 4) {
      ctx.fillStyle = active ? brand : surface;
      ctx.strokeStyle = active ? brand : line;
      ctx.lineWidth = 1;
      roundRect(ctx, sx, badgeY, Math.min(sw, textWidth + 16), 16, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = active ? "#ffffff" : muted;
      ctx.fillText(label, sx + 8, badgeY + 11.5);
    }
    if (settings.safeArea && sw > 60 && sh > 60) {
      const margin = Math.min(sw, sh) * 0.06;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = brand;
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + margin, sy + margin, sw - margin * 2, sh - margin * 2);
      ctx.restore();
    }
    const bleed = Number(settings.bleed) || 0;
    if (bleed > 0) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - bleed * zoom, sy - bleed * zoom, sw + bleed * zoom * 2, sh + bleed * zoom * 2);
      ctx.restore();
    }
  }
}

function niceStep(zoom) {
  const candidates = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  for (const step of candidates) {
    if (step * zoom >= 46) return step;
  }
  return 10000;
}

export function renderRulers(rulerTop, rulerLeft, width, height, vpt, { showRulers = true } = {}) {
  if (!rulerTop || !rulerLeft) return;
  rulerTop.hidden = !showRulers;
  rulerLeft.hidden = !showRulers;
  if (!showRulers) return;
  const topCtx = prepareCanvas(rulerTop, width, RULER_SIZE);
  const leftCtx = prepareCanvas(rulerLeft, RULER_SIZE, height);
  if (!topCtx || !leftCtx) return;
  const zoom = vpt[0] || 1;
  const step = niceStep(zoom);
  const line = cssVar("--line", "#e4ebff");
  const muted = cssVar("--muted", "#596b9e");
  const surface = cssVar("--surface-2", "#f5f7ff");
  topCtx.fillStyle = surface;
  topCtx.fillRect(0, 0, width, RULER_SIZE);
  leftCtx.fillStyle = surface;
  leftCtx.fillRect(0, 0, RULER_SIZE, height);
  topCtx.strokeStyle = line;
  leftCtx.strokeStyle = line;
  topCtx.beginPath();
  topCtx.moveTo(0, RULER_SIZE - 0.5);
  topCtx.lineTo(width, RULER_SIZE - 0.5);
  topCtx.stroke();
  leftCtx.beginPath();
  leftCtx.moveTo(RULER_SIZE - 0.5, 0);
  leftCtx.lineTo(RULER_SIZE - 0.5, height);
  leftCtx.stroke();
  topCtx.fillStyle = muted;
  topCtx.font = '500 9.5px "Barlow Semi Condensed", sans-serif';
  topCtx.textBaseline = "top";
  const startX = Math.floor(-vpt[4] / zoom / step) * step;
  const endX = (width - vpt[4]) / zoom;
  for (let world = startX; world <= endX + step; world += step) {
    const x = Math.round(world * zoom + vpt[4]) + 0.5;
    if (x < RULER_SIZE || x > width) continue;
    topCtx.beginPath();
    topCtx.moveTo(x, RULER_SIZE - 7);
    topCtx.lineTo(x, RULER_SIZE);
    topCtx.stroke();
    topCtx.fillText(String(Math.round(world)), x + 3, 3);
  }
  leftCtx.fillStyle = muted;
  leftCtx.font = '500 9.5px "Barlow Semi Condensed", sans-serif';
  const startY = Math.floor(-vpt[5] / zoom / step) * step;
  const endY = (height - vpt[5]) / zoom;
  for (let world = startY; world <= endY + step; world += step) {
    const y = Math.round(world * zoom + vpt[5]) + 0.5;
    if (y < RULER_SIZE || y > height) continue;
    leftCtx.beginPath();
    leftCtx.moveTo(RULER_SIZE - 7, y);
    leftCtx.lineTo(RULER_SIZE, y);
    leftCtx.stroke();
    leftCtx.save();
    leftCtx.translate(3, y - 3);
    leftCtx.rotate(-Math.PI / 2);
    leftCtx.textBaseline = "bottom";
    leftCtx.fillText(String(Math.round(world)), 0, 0);
    leftCtx.restore();
  }
}

export { RULER_SIZE };

