// Vector Studio scene model: artboards, objects and strict import sanitisation.
// Objects use Fabric-compatible JSON with a few extra editable properties.

import { uid, clamp } from "../../_shared/js/util.js";
import { isColorString, sanitizeColor } from "./color.js";
import { parsePathData } from "./engine/path.js";

export const VECTOR_FORMAT = "usad.vector/v1";
export const OBJECT_EXTRA_PROPS = ["id", "name", "locked"];

export const OBJECT_TYPES = new Set([
  "rect", "circle", "ellipse", "triangle", "line", "polygon", "path",
  "textbox", "i-text", "text", "image", "group"
]);

export const ARTBOARD_PRESETS = [
  { id: "square", w: 1024, h: 1024 },
  { id: "landscape", w: 1280, h: 720 },
  { id: "portrait", w: 720, h: 1280 },
  { id: "logo", w: 800, h: 800 },
  { id: "icon", w: 512, h: 512 },
  { id: "social", w: 1080, h: 1080 },
  { id: "presentation", w: 1920, h: 1080 },
  { id: "print", w: 2480, h: 1754 },
  { id: "custom", w: 1000, h: 700 }
];

export const DEFAULT_SETTINGS = {
  grid: true,
  gridSize: 10,
  snap: true,
  showRulers: true,
  showGuides: true,
  safeArea: false,
  bleed: 0
};

export function createArtboard(overrides = {}) {
  const w = clamp(Number(overrides.w) || 1000, 16, 20000);
  const h = clamp(Number(overrides.h) || 700, 16, 20000);
  return {
    id: overrides.id || uid("art"),
    name: String(overrides.name || "Artboard").slice(0, 80),
    x: Number.isFinite(Number(overrides.x)) ? Number(overrides.x) : 0,
    y: Number.isFinite(Number(overrides.y)) ? Number(overrides.y) : 0,
    w,
    h,
    background: overrides.background === "transparent" ? "transparent" : sanitizeColor(overrides.background, "#ffffff")
  };
}

export function createScene(name = "") {
  const artboard = createArtboard({ name: "Artboard 1", w: 1000, h: 700, x: 0, y: 0 });
  return {
    format: VECTOR_FORMAT,
    meta: { name: String(name || "").slice(0, 120) },
    settings: { ...DEFAULT_SETTINGS },
    artboards: [artboard],
    activeArtboardId: artboard.id,
    objects: []
  };
}

export function findArtboard(scene, id) {
  return (scene.artboards || []).find((artboard) => artboard.id === id) || null;
}

export function activeArtboard(scene) {
  return findArtboard(scene, scene.activeArtboardId) || scene.artboards?.[0] || null;
}

export function nextArtboardPlacement(scene, w, h) {
  const artboards = scene.artboards || [];
  if (!artboards.length) return { x: 0, y: 0 };
  let maxRight = -Infinity;
  let minY = Infinity;
  for (const artboard of artboards) {
    maxRight = Math.max(maxRight, artboard.x + artboard.w);
    minY = Math.min(minY, artboard.y);
  }
  return { x: Math.round(maxRight + 80), y: Math.round(minY) };
}

function finiteNumber(value, fallback, min = -1e6, max = 1e6) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return clamp(number, min, max);
}

function sanitizeGradient(raw) {
  if (!raw || typeof raw !== "object") return null;
  const type = raw.type === "radial" ? "radial" : "linear";
  const coords = raw.coords && typeof raw.coords === "object" ? raw.coords : {};
  const stops = Array.isArray(raw.colorStops) ? raw.colorStops.slice(0, 32) : [];
  if (!stops.length) return null;
  const out = {
    type,
    coords: {
      x1: finiteNumber(coords.x1, 0, -10000, 10000),
      y1: finiteNumber(coords.y1, 0, -10000, 10000),
      x2: finiteNumber(coords.x2, 1, -10000, 10000),
      y2: finiteNumber(coords.y2, 0, -10000, 10000),
      r1: finiteNumber(coords.r1, 0, 0, 10000),
      r2: finiteNumber(coords.r2, 1, 0, 10000)
    },
    colorStops: stops
      .filter((stop) => stop && typeof stop === "object")
      .map((stop) => ({
        offset: finiteNumber(stop.offset, 0, 0, 1),
        color: sanitizeColor(stop.color, "#2877f5")
      }))
  };
  if (raw.gradientUnits === "percentage" || raw.gradientUnits === "pixels") out.gradientUnits = raw.gradientUnits;
  if (Array.isArray(raw.gradientTransform) && raw.gradientTransform.length === 6) {
    out.gradientTransform = raw.gradientTransform.map((value) => finiteNumber(value, 0, -10000, 10000));
  }
  return out;
}

function sanitizePaint(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string") return isColorString(value) ? value.trim() : fallback;
  if (typeof value === "object") {
    const gradient = sanitizeGradient(value);
    return gradient || fallback;
  }
  return fallback;
}

function sanitizeShadow(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    color: sanitizeColor(raw.color, "rgba(0,0,0,0.35)"),
    blur: finiteNumber(raw.blur, 8, 0, 200),
    offsetX: finiteNumber(raw.offsetX, 2, -500, 500),
    offsetY: finiteNumber(raw.offsetY, 2, -500, 500),
    affectStroke: Boolean(raw.affectStroke),
    nonScaling: Boolean(raw.nonScaling)
  };
}

const FILTER_TYPES = new Set([
  "Brightness", "Contrast", "Saturation", "Grayscale", "Blur", "HueRotation", "Invert", "Sepia", "Gamma", "Vibrance"
]);

function sanitizeFilters(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const raw of list.slice(0, 16)) {
    if (!raw || typeof raw !== "object" || !FILTER_TYPES.has(raw.type)) continue;
    const filter = { type: raw.type };
    for (const key of ["brightness", "contrast", "saturation", "rotation", "blur", "invert", "sepia", "gamma", "vibrance"]) {
      if (raw[key] !== undefined && Number.isFinite(Number(raw[key]))) {
        const limit = key === "rotation" ? 180 : 1;
        const min = key === "rotation" ? -180 : key === "brightness" || key === "contrast" || key === "saturation" ? -1 : 0;
        filter[key] = clamp(Number(raw[key]), min, limit);
        if (key === "gamma") filter.gamma = clamp(Number(raw[key]), 0.01, 5);
      }
    }
    if (raw.type === "Grayscale") {
      filter.mode = ["average", "lightness", "luminosity"].includes(raw.mode) ? raw.mode : "average";
    }
    if (raw.type === "Blur" && filter.blur !== undefined) filter.blur = clamp(filter.blur, 0, 1);
    out.push(filter);
  }
  return out;
}

function sanitizePathArray(value) {
  if (typeof value === "string") {
    const segments = parsePathData(value.slice(0, 200000)).slice(0, 20000);
    return segments.map((seg) => {
      if (seg.cmd === "C") return ["C", seg.x1, seg.y1, seg.x2, seg.y2, seg.x, seg.y];
      if (seg.cmd === "L") return ["L", seg.x, seg.y];
      if (seg.cmd === "M") return ["M", seg.x, seg.y];
      return ["Z"];
    });
  }
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const entry of value.slice(0, 20000)) {
    if (!Array.isArray(entry) || !entry.length) continue;
    const command = String(entry[0] || "");
    if (!/^[a-zA-Z]$/.test(command)) continue;
    const values = entry.slice(1, 9).map((item) => finiteNumber(item, 0, -1e6, 1e6));
    out.push([command, ...values]);
  }
  return out.length ? out : null;
}

const COMPOSITE_OPS = new Set([
  "source-over", "source-atop", "source-in", "source-out", "destination-over", "destination-atop",
  "destination-in", "destination-out", "lighter", "copy", "xor", "multiply", "screen", "overlay",
  "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference",
  "exclusion", "hue", "saturation", "color", "luminosity"
]);

const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/;
const FONT_FAMILY_RE = /^[\w\s.,:'"()-]{1,120}$/;

function sanitizeText(value, max) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max);
}

const NUMBER_LIMITS = {
  left: [-1e6, 1e6, 0], top: [-1e6, 1e6, 0], width: [0, 200000, 100], height: [0, 200000, 100],
  scaleX: [-1000, 1000, 1], scaleY: [-1000, 1000, 1], angle: [-36000, 36000, 0],
  skewX: [-89, 89, 0], skewY: [-89, 89, 0], opacity: [0, 1, 1], strokeWidth: [0, 500, 0],
  strokeMiterLimit: [1, 100, 4], strokeDashOffset: [-10000, 10000, 0], rx: [0, 100000, 0],
  ry: [0, 100000, 0], x1: [-1e6, 1e6, 0], y1: [-1e6, 1e6, 0], x2: [-1e6, 1e6, 0],
  y2: [-1e6, 1e6, 0], fontSize: [1, 2000, 32], charSpacing: [-1000, 5000, 0],
  lineHeight: [0.5, 5, 1.16], cropX: [0, 200000, 0], radius: [0, 100000, 0]
};

export function sanitizeObject(raw, depth = 0) {
  if (!raw || typeof raw !== "object" || depth > 6) return null;
  if (!OBJECT_TYPES.has(raw.type)) return null;
  const type = raw.type;
  const out = { type };
  for (const [key, [min, max, fallback]] of Object.entries(NUMBER_LIMITS)) {
    if (raw[key] !== undefined) out[key] = finiteNumber(raw[key], fallback, min, max);
  }
  if (raw.visible !== undefined) out.visible = raw.visible !== false;
  if (raw.locked !== undefined) out.locked = Boolean(raw.locked);
  if (typeof raw.id === "string" && /^[\w-]{1,64}$/.test(raw.id)) out.id = raw.id;
  if (raw.name !== undefined) out.name = sanitizeText(raw.name, 200);
  if (raw.strokeUniform !== undefined) out.strokeUniform = Boolean(raw.strokeUniform);
  if (raw.paintFirst === "stroke") out.paintFirst = "stroke";
  if (raw.fillRule === "evenodd") out.fillRule = "evenodd";
  if (typeof raw.globalCompositeOperation === "string" && COMPOSITE_OPS.has(raw.globalCompositeOperation)) {
    out.globalCompositeOperation = raw.globalCompositeOperation;
  }
  if (raw.flipX !== undefined) out.flipX = Boolean(raw.flipX);
  if (raw.flipY !== undefined) out.flipY = Boolean(raw.flipY);
  if (raw.excludeFromExport !== undefined) out.excludeFromExport = Boolean(raw.excludeFromExport);
  if (raw.strokeDashArray !== undefined) {
    out.strokeDashArray = Array.isArray(raw.strokeDashArray)
      ? raw.strokeDashArray.slice(0, 32).map((value) => finiteNumber(value, 0, 0, 1000))
      : null;
  }
  if (raw.fill !== undefined) out.fill = sanitizePaint(raw.fill, null);
  if (raw.stroke !== undefined) out.stroke = sanitizePaint(raw.stroke, null);
  if (raw.textBackgroundColor !== undefined && raw.textBackgroundColor !== null) {
    out.textBackgroundColor = sanitizeColor(raw.textBackgroundColor, "transparent");
  }
  if (raw.strokeLineCap && ["butt", "round", "square"].includes(raw.strokeLineCap)) out.strokeLineCap = raw.strokeLineCap;
  if (raw.strokeLineJoin && ["miter", "round", "bevel"].includes(raw.strokeLineJoin)) out.strokeLineJoin = raw.strokeLineJoin;
  if (raw.shadow) {
    const shadow = sanitizeShadow(raw.shadow);
    if (shadow) out.shadow = shadow;
  }
  if (raw.filters !== undefined) {
    const filters = sanitizeFilters(raw.filters);
    if (filters) out.filters = filters;
  }
  if (raw.clipPath && typeof raw.clipPath === "object" && depth < 5) {
    const clip = sanitizeObject({ ...raw.clipPath, type: raw.clipPath.type || "rect" }, depth + 1);
    if (clip && ["rect", "ellipse", "circle", "polygon", "path"].includes(clip.type)) out.clipPath = clip;
  }
  if (type === "polygon") {
    if (!Array.isArray(raw.points)) return null;
    out.points = raw.points.slice(0, 5000).map((point) => ({
      x: finiteNumber(point?.x, 0, -1e6, 1e6),
      y: finiteNumber(point?.y, 0, -1e6, 1e6)
    }));
    if (out.points.length < 3) return null;
  }
  if (type === "path") {
    const path = sanitizePathArray(raw.path);
    if (!path) return null;
    out.path = path;
  }
  return finishObjectSanitize(out, raw, type, depth);
}

const TEXT_STYLE_NUMBER_KEYS = {
  strokeWidth: [0, 500],
  fontSize: [1, 2000],
  charSpacing: [-1000, 5000],
  lineHeight: [0.5, 5],
  deltaY: [-1000, 1000]
};

function sanitizeCharStyle(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  if (raw.fill !== undefined) out.fill = sanitizePaint(raw.fill, null);
  if (raw.stroke !== undefined) out.stroke = sanitizePaint(raw.stroke, null);
  if (raw.textBackgroundColor !== undefined && raw.textBackgroundColor !== null) {
    out.textBackgroundColor = sanitizeColor(raw.textBackgroundColor, "transparent");
  }
  if (typeof raw.fontFamily === "string" && FONT_FAMILY_RE.test(raw.fontFamily)) {
    out.fontFamily = raw.fontFamily;
  }
  if (raw.fontWeight === "bold") out.fontWeight = 700;
  else if (raw.fontWeight === "normal") out.fontWeight = 400;
  else if (Number.isFinite(Number(raw.fontWeight))) {
    out.fontWeight = clamp(Number(raw.fontWeight), 100, 900);
  }
  if (["italic", "oblique", "normal"].includes(raw.fontStyle)) out.fontStyle = raw.fontStyle;
  if (typeof raw.textDecoration === "string" && raw.textDecoration.length <= 40) {
    out.textDecoration = raw.textDecoration;
  }
  for (const key of ["overline", "underline", "linethrough"]) {
    if (raw[key] !== undefined) out[key] = Boolean(raw[key]);
  }
  for (const [key, [min, max]] of Object.entries(TEXT_STYLE_NUMBER_KEYS)) {
    if (raw[key] !== undefined && Number.isFinite(Number(raw[key]))) {
      out[key] = clamp(Number(raw[key]), min, max);
    }
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeTextStyles(raw) {
  if (Array.isArray(raw)) {
    const out = [];
    for (const entry of raw.slice(0, 2000)) {
      if (!entry || typeof entry !== "object") continue;
      const start = Math.max(0, Math.floor(Number(entry.start)));
      const end = Math.max(0, Math.floor(Number(entry.end)));
      const style = sanitizeCharStyle(entry.style);
      if (!style || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      out.push({ start, end, style });
    }
    return out;
  }
  if (raw && typeof raw === "object") {
    const out = {};
    for (const [line, chars] of Object.entries(raw).slice(0, 500)) {
      if (!/^\d+$/.test(line) || !chars || typeof chars !== "object") continue;
      const lineStyles = {};
      for (const [index, styleRaw] of Object.entries(chars).slice(0, 2000)) {
        if (!/^\d+$/.test(index)) continue;
        const style = sanitizeCharStyle(styleRaw);
        if (style) lineStyles[index] = style;
      }
      if (Object.keys(lineStyles).length) out[line] = lineStyles;
    }
    return out;
  }
  return {};
}

function finishObjectSanitize(out, raw, type, depth) {
  if (type === "line") {
    if (out.x1 === undefined) out.x1 = 0;
    if (out.y1 === undefined) out.y1 = 0;
    if (out.x2 === undefined) out.x2 = 100;
    if (out.y2 === undefined) out.y2 = 0;
  }
  if (type === "textbox" || type === "i-text" || type === "text") {
    out.text = sanitizeText(raw.text, 5000);
    out.fontFamily = typeof raw.fontFamily === "string" && FONT_FAMILY_RE.test(raw.fontFamily)
      ? raw.fontFamily
      : "Barlow Semi Condensed";
    out.fontSize = out.fontSize ?? 32;
    out.fontWeight = raw.fontWeight === "bold" ? 700 : clamp(Number(raw.fontWeight) || 400, 100, 900);
    out.fontStyle = ["italic", "oblique"].includes(raw.fontStyle) ? raw.fontStyle : "normal";
    out.textAlign = ["left", "center", "right", "justify"].includes(raw.textAlign) ? raw.textAlign : "left";
    if (type === "textbox") out.width = out.width ?? 240;
    if (raw.underline !== undefined) out.underline = Boolean(raw.underline);
    if (raw.linethrough !== undefined) out.linethrough = Boolean(raw.linethrough);
    if (raw.overline !== undefined) out.overline = Boolean(raw.overline);
    if (out.fill === null || out.fill === undefined) out.fill = "#101f68";
    // Fabric's Textbox serializer requires a styles object; never emit undefined.
    out.styles = sanitizeTextStyles(raw.styles);
  }
  if (type === "image") {
    if (typeof raw.src !== "string" || raw.src.length > 12 * 1024 * 1024 || !DATA_IMAGE_RE.test(raw.src)) return null;
    out.src = raw.src.replace(/\s+/g, "");
  }
  if (type === "group") {
    if (!Array.isArray(raw.objects)) return null;
    const children = [];
    for (const child of raw.objects.slice(0, 2000)) {
      const clean = sanitizeObject(child, depth + 1);
      if (clean) children.push(clean);
    }
    if (!children.length) return null;
    out.objects = children;
  }
  return out;
}

export function sanitizeScene(input, { name = "" } = {}) {
  const source = input && typeof input === "object"
    ? input.project || input.scene || input.model || input.data || input
    : null;
  const fresh = createScene(name);
  if (!source || typeof source !== "object") return fresh;

  const scene = fresh;
  scene.meta.name = sanitizeText(source.meta?.name || source.name || name || "", 120);

  const settings = source.settings && typeof source.settings === "object" ? source.settings : {};
  scene.settings = {
    grid: settings.grid === undefined ? true : Boolean(settings.grid),
    gridSize: finiteNumber(settings.gridSize, 10, 2, 500),
    snap: settings.snap === undefined ? true : Boolean(settings.snap),
    showRulers: settings.showRulers === undefined ? true : Boolean(settings.showRulers),
    showGuides: settings.showGuides === undefined ? true : Boolean(settings.showGuides),
    safeArea: Boolean(settings.safeArea),
    bleed: finiteNumber(settings.bleed, 0, 0, 500)
  };

  const artboards = [];
  for (const raw of Array.isArray(source.artboards) ? source.artboards.slice(0, 24) : []) {
    if (!raw || typeof raw !== "object") continue;
    artboards.push(
      createArtboard({
        id: typeof raw.id === "string" && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : undefined,
        name: sanitizeText(raw.name, 80) || `Artboard ${artboards.length + 1}`,
        x: finiteNumber(raw.x, 0, -1e6, 1e6),
        y: finiteNumber(raw.y, 0, -1e6, 1e6),
        w: finiteNumber(raw.w, 1000, 16, 20000),
        h: finiteNumber(raw.h, 700, 16, 20000),
        background: raw.background === "transparent" ? "transparent" : sanitizeColor(raw.background, "#ffffff")
      })
    );
  }
  scene.artboards = artboards.length ? artboards : fresh.artboards;
  scene.activeArtboardId = scene.artboards.some((artboard) => artboard.id === source.activeArtboardId)
    ? source.activeArtboardId
    : scene.artboards[0].id;

  const objects = [];
  for (const raw of Array.isArray(source.objects) ? source.objects.slice(0, 4000) : []) {
    const clean = sanitizeObject(raw);
    if (clean) objects.push(clean);
  }
  scene.objects = objects;
  return scene;
}



