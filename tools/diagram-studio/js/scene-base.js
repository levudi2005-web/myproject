// Shared helpers for the plain scene tree used by the DOM renderer and SVG export.

export const FONT_STACK = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

export function cleanColor(value) {
  return !value || value === "transparent" || value === "none" ? "none" : value;
}

export function base(node, extra = {}) {
  return {
    fill: cleanColor(node.fill),
    stroke: cleanColor(node.stroke),
    "stroke-width": 1.6,
    "stroke-linejoin": "round",
    ...extra
  };
}

export function strokeOnly(node, extra = {}) {
  return {
    fill: "none",
    stroke: cleanColor(node.stroke),
    "stroke-width": 1.8,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    ...extra
  };
}

export function diamondPoints(cx, y, w, h) {
  return `${cx},${y} ${cx + w / 2},${y + h / 2} ${cx},${y + h} ${cx - w / 2},${y + h / 2}`;
}
