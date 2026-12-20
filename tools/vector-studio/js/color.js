// Color helpers for Vector Studio: validation and conversions (pure JS).

const NAMED = new Set([
  "transparent", "black", "white", "red", "green", "blue", "yellow", "orange", "purple", "pink",
  "gray", "grey", "cyan", "magenta", "brown", "navy", "teal", "lime", "maroon", "olive", "silver",
  "gold", "indigo", "violet", "coral", "salmon", "khaki", "beige", "ivory", "turquoise", "plum"
]);

const HEX_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const FUNC_RE = /^(?:rgba?|hsla?)\(\s*[-+0-9.%]+(?:\s*[,\s]\s*[-+0-9.%]+){2,3}\s*\)$/i;

export function isColorString(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || text.length > 64) return false;
  if (HEX_RE.test(text)) return true;
  if (FUNC_RE.test(text)) return true;
  return NAMED.has(text.toLowerCase());
}

export function sanitizeColor(value, fallback = "#000000") {
  return isColorString(value) ? String(value).trim() : fallback;
}

export function hexToRgb(hex) {
  let text = String(hex || "").trim().replace(/^#/, "");
  if (text.length === 3 || text.length === 4) {
    text = text
      .split("")
      .map((char) => char + char)
      .join("");
  }
  if (text.length !== 6 && text.length !== 8) return null;
  const r = parseInt(text.slice(0, 2), 16);
  const g = parseInt(text.slice(2, 4), 16);
  const b = parseInt(text.slice(4, 6), 16);
  const a = text.length === 8 ? Math.round((parseInt(text.slice(6, 8), 16) / 255) * 1000) / 1000 : 1;
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return { r, g, b, a };
}

export function rgbToHex({ r, g, b }) {
  const part = (value) =>
    Math.max(0, Math.min(255, Math.round(Number(value) || 0)))
      .toString(16)
      .padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function rgbToHsl({ r, g, b, a = 1 }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100), a };
}

export function hslToRgb({ h, s, l, a = 1 }) {
  const hn = ((Number(h) % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, Number(s))) / 100;
  const ln = Math.max(0, Math.min(100, Number(l))) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hn < 60) [rp, gp, bp] = [c, x, 0];
  else if (hn < 120) [rp, gp, bp] = [x, c, 0];
  else if (hn < 180) [rp, gp, bp] = [0, c, x];
  else if (hn < 240) [rp, gp, bp] = [0, x, c];
  else if (hn < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
    a: Number(a)
  };
}

function parseRgbFunction(text) {
  const match = text.match(/^rgba?\((.*)\)$/i);
  if (!match) return null;
  const parts = match[1].split(/[,/\s]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (value) => {
    const textValue = String(value).trim();
    if (textValue.endsWith("%")) return Math.round((parseFloat(textValue) / 100) * 255);
    return Math.round(parseFloat(textValue));
  };
  const r = channel(parts[0]);
  const g = channel(parts[1]);
  const b = channel(parts[2]);
  const a = parts[3] === undefined ? 1 : Number.parseFloat(parts[3]);
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return { r, g, b, a: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1 };
}

function parseHslFunction(text) {
  const match = text.match(/^hsla?\((.*)\)$/i);
  if (!match) return null;
  const parts = match[1].split(/[,/\s]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const h = parseFloat(parts[0]);
  const s = parseFloat(parts[1]);
  const l = parseFloat(parts[2]);
  const a = parts[3] === undefined ? 1 : Number.parseFloat(parts[3]);
  if ([h, s, l].some((n) => Number.isNaN(n))) return null;
  return hslToRgb({ h, s, l, a: Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1 });
}

export function parseColor(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (!text) return null;
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (HEX_RE.test(text)) return hexToRgb(text);
  if (text.startsWith("rgb")) return parseRgbFunction(text);
  if (text.startsWith("hsl")) return parseHslFunction(text);
  if (NAMED.has(text)) {
    if (typeof document !== "undefined") {
      const probe = document.createElement("span");
      probe.style.color = text;
      probe.style.display = "none";
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe).color;
      probe.remove();
      return parseRgbFunction(computed);
    }
    return null;
  }
  return null;
}

export function toHex(value, fallback = "#000000") {
  const parsed = parseColor(value);
  if (!parsed) return fallback;
  return rgbToHex(parsed);
}

export function toRgba(value, fallback = "rgba(0,0,0,1)") {
  const parsed = parseColor(value);
  if (!parsed) return fallback;
  return `rgba(${parsed.r},${parsed.g},${parsed.b},${Math.round(parsed.a * 1000) / 1000})`;
}

export function rgbToHsv({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h), s: Math.round((max === 0 ? 0 : d / max) * 100), v: Math.round(max * 100) };
}

export function hsvToRgb({ h, s, v }) {
  const c = (v / 100) * (s / 100);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v / 100 - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
    a: 1
  };
}

export const VECTOR_PALETTES = [
  { id: "usad", colors: ["#2877f5", "#101f68", "#5b9bff", "#9cc8ff", "#e4ebff", "#12c99c", "#ffc142", "#ae91f6"] },
  { id: "professional", colors: ["#1d4ed8", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#dbeafe", "#eff6ff"] },
  { id: "ocean", colors: ["#0f766e", "#0d9488", "#14b8a6", "#2dd4bf", "#5eead4", "#0ea5e9", "#38bdf8", "#7dd3fc"] },
  { id: "pastel", colors: ["#ffb3c6", "#ffd6a5", "#fdffb6", "#caffbf", "#9bf6ff", "#a0c4ff", "#bdb2ff", "#ffc6ff"] },
  { id: "nature", colors: ["#166534", "#15803d", "#22c55e", "#84cc16", "#a3e635", "#ca8a04", "#d97706", "#78350f"] },
  { id: "warm", colors: ["#9a3412", "#c2410c", "#ea580c", "#f97316", "#fb923c", "#fbbf24", "#facc15", "#fde68a"] },
  { id: "mono", colors: ["#0f172a", "#1e293b", "#334155", "#475569", "#64748b", "#94a3b8", "#cbd5e1", "#e2e8f0"] },
  { id: "contrast", colors: ["#000000", "#ffffff", "#e11d48", "#facc15", "#2563eb", "#16a34a", "#7c3aed", "#f97316"] }
];

