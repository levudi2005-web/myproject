// Scene -> SVG text serializer (pure string, no DOM APIs).

export function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const EMPTY_TAGS = new Set(["rect", "circle", "ellipse", "line", "path", "polygon", "polyline", "image", "use", "stop"]);

function serializeAttrs(attrs) {
  let out = "";
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (value === true) out += ` ${key}`;
    else out += ` ${key}="${escapeXml(value)}"`;
  }
  return out;
}

export function sceneNodeToString(node) {
  if (!node) return "";
  if (node.attrs && node.attrs["data-hit"]) return "";
  const attrs = serializeAttrs(node.attrs);
  const hasText = node.text !== undefined && node.text !== null;
  const children = node.children || [];
  if (!hasText && !children.length) {
    if (EMPTY_TAGS.has(node.tag)) return `<${node.tag}${attrs}/>`;
    return `<${node.tag}${attrs}></${node.tag}>`;
  }
  let inner = hasText ? escapeXml(node.text) : "";
  for (const child of children) inner += sceneNodeToString(child);
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

export function sceneToSvgString(scene) {
  if (!scene) throw Object.assign(new Error("empty_svg"), { code: "empty_svg" });
  const { width, height, viewBox, elements } = scene;
  const rootAttrs =
    `xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.ceil(width))}" height="${Math.max(1, Math.ceil(height))}"` +
    ` viewBox="${Math.round(viewBox.x * 10) / 10} ${Math.round(viewBox.y * 10) / 10} ${Math.ceil(viewBox.w)} ${Math.ceil(viewBox.h)}"`;
  const inner = (elements || []).map((node) => sceneNodeToString(node)).join("");
  return `<svg ${rootAttrs}>${inner}</svg>`;
}

export function sceneHasContent(scene) {
  if (!scene) return false;
  for (const layer of scene.elements || []) {
    if (layer.attrs && layer.attrs.class === "layer-edges" && layer.children && layer.children.length) return true;
    if (layer.attrs && layer.attrs.class === "layer-nodes" && layer.children && layer.children.length) return true;
  }
  return false;
}
