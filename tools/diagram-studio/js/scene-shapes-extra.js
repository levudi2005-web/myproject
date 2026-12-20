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

  if (type === "package") {
    const tabW = Math.max(48, w * 0.38);
    const tabH = Math.min(22, h * 0.22);
    return {
      elements: [
        { tag: "path", attrs: { ...b, d: `M ${x} ${y + tabH} H ${x + tabW} V ${y} H ${x + w} V ${y + h} H ${x} Z` } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.1, x1: x, y1: y + tabH, x2: x + w, y2: y + tabH } }
      ],
      textBox: { x: x + 8, y: y + tabH, w: w - 16, h: h - tabH }
    };
  }

  if (type === "boundary") {
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 4 } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.2, x1: x + 22, y1: y, x2: x + 22, y2: y + h } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.2, x1: x + w - 22, y1: y, x2: x + w - 22, y2: y + h } }
      ],
      textBox: { x: x + 24, y, w: w - 48, h }
    };
  }

  if (type === "control") {
    return {
      elements: [
        { tag: "ellipse", attrs: { ...b, cx, cy: y + h * 0.56, rx: w / 2, ry: h * 0.38 } },
        { tag: "path", attrs: { ...s, "stroke-width": 1.8, d: `M ${cx + 2} ${y + h * 0.18} L ${cx - w * 0.16} ${y + h * 0.12} M ${cx + 2} ${y + h * 0.18} L ${cx + w * 0.12} ${y + h * 0.02}` } }
      ],
      textBox: { x: x + 6, y: y + h * 0.3, w: w - 12, h: h * 0.5 }
    };
  }

  if (type === "entity") {
    return {
      elements: [
        { tag: "ellipse", attrs: { ...b, cx, cy: y + h * 0.38, rx: w / 2, ry: h * 0.38 } },
        { tag: "line", attrs: { ...s, "stroke-width": 1.4, x1: x, y1: y + h * 0.88, x2: x + w, y2: y + h * 0.88 } }
      ],
      textBox: { x: x + 6, y: y + h * 0.14, w: w - 12, h: h * 0.48 }
    };
  }

  if (type === "loadBalancer") {
    const k = Math.min(22, w * 0.16);
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 8 } },
        { tag: "polygon", attrs: { ...s, "stroke-width": 1.3, fill: "none", points: `${cx},${y + 10} ${cx + k},${y + h / 2} ${cx},${y + h - 10} ${cx - k},${y + h / 2}` } },
        { tag: "path", attrs: { ...s, "stroke-width": 1.1, d: `M ${x + 14} ${y + h / 2} H ${cx - k} M ${cx + k} ${y + h / 2} H ${x + w - 14}` } }
      ],
      textBox: { x: x + 6, y: y + h - 18, w: w - 12, h: 16 }
    };
  }

  if (type === "queue") {
    return {
      elements: [
        { tag: "rect", attrs: { ...b, x, y, width: w, height: h, rx: 4 } },
        { tag: "path", attrs: { ...s, "stroke-width": 1.1, d: `M ${x + 18} ${y} V ${y + h} M ${x + w - 18} ${y} V ${y + h}` } }
      ],
      textBox: { x: x + 22, y, w: w - 44, h }
    };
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
