// Scene geometry for the larger composite shapes (UML actor/class/component, network devices).

import { base, strokeOnly, cleanColor } from "./scene-base.js";

export function extraShapeElements(node) {
  const { x, y, w, h } = node;
  const cx = x + w / 2;
  const b = base(node);
  const s = strokeOnly(node);
  const type = node.type;

  if (type === "actor") {
    const headR = Math.min(h * 0.12, w * 0.28);
    const headY = y + headR + 2;
    const neckY = headY + headR;
    const hipY = y + h * 0.62;
    return {
      elements: [
        { tag: "ellipse", attrs: { ...s, cx, cy: headY, rx: headR, ry: headR } },
        { tag: "line", attrs: { ...s, x1: cx, y1: neckY, x2: cx, y2: hipY } },
        { tag: "line", attrs: { ...s, x1: x + w * 0.18, y1: y + h * 0.4, x2: x + w * 0.82, y2: y + h * 0.4 } },
        { tag: "path", attrs: { ...s, d: `M ${cx} ${hipY} L ${cx - w * 0.2} ${y + h * 0.82} M ${cx} ${hipY} L ${cx + w * 0.2} ${y + h * 0.82}` } }
      ],
      textBox: { x, y: y + h - 24, w, h: 24 }
    };
  }

  if (type === "classBox") {
    const head = 34;
    const mid = y + head + (h - head) * 0.5;
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 6 } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.1, x1: x, y1: y + head, x2: x + w, y2: y + head } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.1, x1: x, y1: mid, x2: x + w, y2: mid } }
      ],
      textBox: { x, y, w, h: head }
    };
  }

  if (type === "component") {
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x: x + 10, y, width: w - 10, height: h, rx: 6 } },
        { tag: "rect", attrs: { ...b, x, y: y + h * 0.24, width: 18, height: 10, rx: 2 } },
        { tag: "rect", attrs: { ...b, x, y: y + h * 0.6, width: 18, height: 10, rx: 2 } }
      ],
      textBox: { x: x + 10, y, w: w - 10, h }
    };
  }

  if (type === "server") {
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 8 } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.1, x1: x + 12, y1: y + h * 0.72, x2: x + w - 12, y2: y + h * 0.72 } },
        { tag: "circle", attrs: { cx: x + 17, cy: y + h * 0.86, r: 2.8, fill: cleanColor(node.stroke) } },
        { tag: "circle", attrs: { cx: x + 27, cy: y + h * 0.86, r: 2.8, fill: cleanColor(node.stroke), opacity: 0.5 } }
      ],
      textBox: { x, y, w, h: h * 0.72 }
    };
  }

  if (type === "router" || type === "switchBox") {
    const elements = [{ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 10 } }];
    const rows = type === "router" ? [0.26] : [0.22, 0.4];
    for (const ratio of rows) {
      const ly = y + h * ratio;
      const stroke = cleanColor(node.stroke);
      elements.push({ tag: "line", attrs: { ...s, "stroke-width": 1.4, x1: x + 20, y1: ly, x2: x + w - 20, y2: ly } });
      elements.push({ tag: "polygon", attrs: { points: `${x + w - 14},${ly} ${x + w - 22},${ly - 4} ${x + w - 22},${ly + 4}`, fill: stroke } });
      elements.push({ tag: "polygon", attrs: { points: `${x + 14},${ly} ${x + 22},${ly - 4} ${x + 22},${ly + 4}`, fill: stroke } });
    }
    return { elements, textBox: { x, y: y + h * 0.48, w, h: h * 0.52 } };
  }

  if (type === "firewall") {
    const elements = [{ tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 5 } }];
    const rows = [0.25, 0.5, 0.75];
    let d = "";
    for (let i = 0; i < rows.length; i += 1) {
      const ly = y + h * rows[i];
      d += `M ${x} ${ly} H ${x + w} `;
      const xs = i % 2 === 0 ? [x + w / 3, x + (2 * w) / 3] : [x + w / 2];
      for (const vx of xs) d += `M ${vx} ${ly} V ${ly + h * 0.25} `;
    }
    elements.push({ tag: "path", attrs: { ...s, "stroke-width": 1, opacity: 0.45, d } });
    return { elements, textBox: { x, y, w, h } };
  }

  return null;
}
