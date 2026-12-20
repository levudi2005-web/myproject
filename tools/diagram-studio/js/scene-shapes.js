// Shape geometry as a plain scene tree (shared by the DOM renderer and SVG export).

import { base, strokeOnly, diamondPoints } from "./scene-base.js";
import { extraShapeElements } from "./scene-shapes-extra.js";

export { FONT_STACK, cleanColor } from "./scene-base.js";

export function shapeElements(node) {
  const { x, y, w, h } = node;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const b = base(node);
  const s = strokeOnly(node);
  const els = [];
  let textBox = { x, y, w, h };
  const type = node.type;

  const extra = extraShapeElements(node);
  if (extra) return extra;

  if (type === "roundRect" || type === "bpmnTask" || type === "bpmnSubprocess") {
    els.push({ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 10 } });
    if (type === "bpmnSubprocess") {
      els.push({ tag: "rect", attrs: { ...s, x: cx - 8, y: y + h - 15, width: 16, height: 11, rx: 2, "stroke-width": 1.3 } });
      els.push({ tag: "path", attrs: { ...s, d: `M ${cx - 4} ${y + h - 9.5} H ${cx + 4}`, "stroke-width": 1.3 } });
    }
  } else if (type === "terminator" || type === "bpmnStart" || type === "bpmnEnd") {
    els.push({ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: Math.min(h / 2, 28), "stroke-width": 2 } });
  } else if (type === "decision" || type === "gateway" || type === "bpmnGateway") {
    els.push({ tag: "polygon", attrs: { ...b, points: diamondPoints(cx, y, w, h) } });
    if (type === "bpmnGateway") {
      els.push({
        tag: "path",
        attrs: {
          ...s,
          "stroke-width": 1.5,
          d: `M ${x + w * 0.31} ${y + h * 0.31} L ${x + w * 0.69} ${y + h * 0.69} M ${x + w * 0.69} ${y + h * 0.31} L ${x + w * 0.31} ${y + h * 0.69}`
        }
      });
    }
  } else if (type === "data") {
    const k = Math.min(20, w * 0.16);
    els.push({ tag: "polygon", attrs: { ...b, points: `${x + k},${y} ${x + w},${y} ${x + w - k},${y + h} ${x},${y + h}` } });
  } else if (type === "manualInput") {
    const k = Math.min(18, h * 0.28);
    els.push({ tag: "polygon", attrs: { ...b, points: `${x},${y + k} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}` } });
  } else if (type === "preparation") {
    const k = Math.min(28, w * 0.18);
    els.push({
      tag: "polygon",
      attrs: { ...b, points: `${x + k},${y} ${x + w - k},${y} ${x + w},${y + h / 2} ${x + w - k},${y + h} ${x + k},${y + h} ${x},${y + h / 2}` }
    });
  } else if (type === "display") {
    const k = Math.min(26, w * 0.16);
    const d = `M ${x + k} ${y} H ${x + w} V ${y + h} H ${x + k} C ${x} ${y + h} ${x} ${y} ${x + k} ${y} Z`;
    els.push({ tag: "path", attrs: { ...b, d } });
  } else if (type === "delay") {
    const d = `M ${x} ${y} H ${x + w * 0.68} A ${h / 2} ${h / 2} 0 0 1 ${x + w * 0.68} ${y + h} H ${x} Z`;
    els.push({ tag: "path", attrs: { ...b, d } });
  } else if (type === "offPage") {
    els.push({
      tag: "polygon",
      attrs: { ...b, points: `${x},${y} ${x + w},${y} ${x + w},${y + h * 0.68} ${x + w / 2},${y + h} ${x},${y + h * 0.68}` }
    });
  } else if (type === "merge") {
    els.push({ tag: "polygon", attrs: { ...b, points: `${x},${y} ${x + w},${y} ${x + w / 2},${y + h}` } });
  } else if (type === "document") {
    const wave = h * 0.16;
    const d = `M ${x} ${y} H ${x + w} V ${y + h - wave} C ${x + w * 0.75} ${y + h + wave * 0.4}, ${x + w * 0.25} ${y + h - wave * 1.2}, ${x} ${y + h - wave} Z`;
    els.push({ tag: "path", attrs: { ...b, d } });
  } else if (type === "database") {
    const ry = Math.min(12, h * 0.2);
    const d = `M ${x} ${y + ry} V ${y + h - ry} A ${w / 2} ${ry} 0 0 0 ${x + w} ${y + h - ry} V ${y + ry}`;
    els.push({ tag: "path", attrs: { ...b, d } });
    els.push({ tag: "ellipse", attrs: { ...b, cx, cy: y + ry, rx: w / 2, ry } });
  } else if (type === "circle" || type === "usecase" || type === "interface" || type === "bpmnEvent") {
    els.push({ tag: "ellipse", attrs: { ...b, cx, cy, rx: w / 2, ry: h / 2 } });
    if (type === "bpmnEvent") els.push({ tag: "ellipse", attrs: { ...s, cx, cy, rx: w / 2 - 5, ry: h / 2 - 5, "stroke-width": 1.1 } });
  } else if (type === "hexagon") {
    const k = w * 0.16;
    els.push({ tag: "polygon", attrs: { ...b, points: `${x + k},${y} ${x + w},${y} ${x + w - k},${y + h} ${x},${y + h}` } });
  } else if (type === "cloud") {
    const p = (px, py) => `${x + px * w} ${y + py * h}`;
    const d = `M ${p(0.26, 0.78)} C ${p(0.1, 0.78)} ${p(0.05, 0.64)} ${p(0.12, 0.54)} C ${p(0.05, 0.38)} ${p(0.2, 0.28)} ${p(0.32, 0.36)} C ${p(0.36, 0.14)} ${p(0.62, 0.08)} ${p(0.7, 0.3)} C ${p(0.86, 0.22)} ${p(0.97, 0.4)} ${p(0.88, 0.52)} C ${p(1, 0.64)} ${p(0.93, 0.78)} ${p(0.8, 0.78)} Z`;
    els.push({ tag: "path", attrs: { ...b, d } });
  } else if (type === "note" || type === "bpmnMessage") {
    const fold = Math.min(20, w * 0.18);
    els.push({ tag: "path", attrs: { ...b, d: `M ${x} ${y} H ${x + w - fold} L ${x + w} ${y + fold} V ${y + h} H ${x} Z` } });
    els.push({ tag: "path", attrs: { ...s, "stroke-width": 1.3, d: `M ${x + w - fold} ${y} V ${y + fold} H ${x + w}` } });
    if (type === "bpmnMessage") {
      els.push({ tag: "path", attrs: { ...s, "stroke-width": 1.1, d: `M ${x + 8} ${y + fold + 8} L ${cx} ${cy + 4} L ${x + w - fold - 8} ${y + fold + 8}` } });
      textBox = { x: x + 8, y: y + fold + 6, w: w - 16, h: h - fold - 10 };
    }
  } else if (type === "bpmnTimer") {
    els.push({ tag: "ellipse", attrs: { ...b, cx, cy, rx: w / 2, ry: h / 2 } });
    els.push({ tag: "ellipse", attrs: { ...s, cx, cy, rx: w / 2 - 5, ry: h / 2 - 5, "stroke-width": 1.1 } });
    els.push({ tag: "path", attrs: { ...s, "stroke-width": 1.8, d: `M ${cx} ${cy} V ${cy - h * 0.2} M ${cx} ${cy} L ${cx + w * 0.16} ${cy + h * 0.06}` } });
    textBox = { x, y: y + h - 16, w, h: 16 };
  } else if (type === "group") {
    els.push({ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 14, "stroke-dasharray": "8 6", "stroke-width": 1.3 } });
    textBox = { x, y: y + 6, w, h: 26 };
  } else if (type === "text") {
    textBox = { x, y, w, h };
  } else {
    els.push({ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 6 } });
  }
  return { elements: els, textBox };
}
