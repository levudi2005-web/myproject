// DOM renderer for scene trees (always creates namespaced elements + textContent).

export const SVG_NS = "http://www.w3.org/2000/svg";

function setAttrs(el, attrs) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class" || key === "style") el.setAttribute(key, String(value));
    else el.setAttribute(key, value === true ? "" : String(value));
  }
}

export function sceneNodeToDom(node, doc = document) {
  if (!node) return null;
  const el = doc.createElementNS(SVG_NS, node.tag);
  setAttrs(el, node.attrs || {});
  if (node.text !== undefined && node.text !== null) el.textContent = String(node.text);
  for (const child of node.children || []) {
    const childEl = sceneNodeToDom(child, doc);
    if (childEl) el.appendChild(childEl);
  }
  return el;
}

export function sceneToSvgDom(scene, doc = document) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  setAttrs(svg, {
    xmlns: SVG_NS,
    width: Math.max(1, Math.ceil(scene.width)),
    height: Math.max(1, Math.ceil(scene.height)),
    viewBox: `${scene.viewBox.x} ${scene.viewBox.y} ${scene.viewBox.w} ${scene.viewBox.h}`
  });
  for (const node of scene.elements || []) {
    const el = sceneNodeToDom(node, doc);
    if (el) svg.appendChild(el);
  }
  return svg;
}
