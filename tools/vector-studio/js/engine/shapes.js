// Shape tool definitions and Fabric object factories for Vector Studio.
// All Fabric usage for shape creation goes through this adapter module.

import { uid } from "../../../_shared/js/util.js";

export const SHAPE_TOOL_IDS = [
  "rect", "roundRect", "ellipse", "circle", "triangle", "polygon", "star",
  "line", "arrow", "diamond", "hexagon", "speech", "text", "image"
];

const BASE = 100;

function regularPoints(sides, radius = BASE / 2, rotation = -Math.PI / 2) {
  const points = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i * Math.PI * 2) / sides;
    points.push({ x: radius + Math.cos(angle) * radius, y: radius + Math.sin(angle) * radius });
  }
  return points;
}

function starPoints(points = 5, outer = BASE / 2, inner = BASE / 4.4) {
  const list = [];
  for (let i = 0; i < points * 2; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const radius = i % 2 === 0 ? outer : inner;
    list.push({ x: outer + Math.cos(angle) * radius, y: outer + Math.sin(angle) * radius });
  }
  return list;
}

export const POLYGON_POINT_BUILDERS = {
  polygon: () => regularPoints(5),
  hexagon: () => regularPoints(6),
  diamond: () => [
    { x: BASE / 2, y: 0 },
    { x: BASE, y: BASE / 2 },
    { x: BASE / 2, y: BASE },
    { x: 0, y: BASE / 2 }
  ],
  star: () => starPoints()
};

export const SPEECH_PATH =
  "M16 6 H84 Q94 6 94 16 V60 Q94 70 84 70 H46 L28 88 L32 70 H16 Q6 70 6 60 V16 Q6 6 16 6 Z";

export function shapeDisplayName(type) {
  const map = {
    rect: "Rectangle", roundRect: "Rounded rectangle", ellipse: "Ellipse", circle: "Circle",
    triangle: "Triangle", polygon: "Polygon", star: "Star", line: "Line", arrow: "Arrow",
    diamond: "Diamond", hexagon: "Hexagon", speech: "Speech bubble", text: "Text",
    image: "Image", path: "Path", "i-text": "Text", textbox: "Text", group: "Group"
  };
  return map[type] || "Object";
}

function applyMeta(obj, name, extra = {}) {
  obj.id = extra.id || uid("obj");
  obj.name = String(extra.name || name || shapeDisplayName(obj.type)).slice(0, 200);
  obj.locked = false;
  obj.setCoords();
  return obj;
}

export function createShape(fabric, kind, options = {}) {
  const x = Number(options.x) || 0;
  const y = Number(options.y) || 0;
  const w = Math.max(1, Number(options.w) || 120);
  const h = Math.max(1, Number(options.h) || 90);
  const fill = options.fill === undefined ? "#2877f5" : options.fill;
  const stroke = options.stroke === undefined ? null : options.stroke;
  const strokeWidth = Number.isFinite(Number(options.strokeWidth)) ? Number(options.strokeWidth) : (stroke ? 2 : 0);
  const base = { fill, stroke, strokeWidth, opacity: 1, left: x, top: y };
  let obj = null;
  switch (kind) {
    case "rect":
      obj = new fabric.Rect({ ...base, width: w, height: h });
      break;
    case "roundRect": {
      const r = Math.min(Math.max(4, Math.min(w, h) * 0.18), 60);
      obj = new fabric.Rect({ ...base, width: w, height: h, rx: r, ry: r });
      break;
    }
    case "ellipse":
      obj = new fabric.Ellipse({ ...base, width: w, height: h, rx: w / 2, ry: h / 2 });
      break;
    case "circle": {
      const d = Math.max(w, h);
      obj = new fabric.Ellipse({ ...base, width: d, height: d, rx: d / 2, ry: d / 2 });
      break;
    }
    case "triangle":
      obj = new fabric.Triangle({ ...base, width: w, height: h });
      break;
    case "polygon":
    case "hexagon":
    case "diamond":
    case "star": {
      const points = POLYGON_POINT_BUILDERS[kind]();
      obj = new fabric.Polygon(points, {
        ...base,
        left: x,
        top: y,
        scaleX: w / BASE,
        scaleY: h / BASE,
        strokeWidth: strokeWidth ? strokeWidth / Math.max(0.01, Math.min(w / BASE, h / BASE)) : strokeWidth
      });
      break;
    }
    case "line":
    case "arrow": {
      const x2 = x + w;
      const y2 = y + h;
      const d = kind === "arrow"
        ? `M${x} ${y} L${x2} ${y2} M${x2 - 12} ${y2 - 4} L${x2} ${y2} L${x2 - 4} ${y2 - 12}`
        : `M${x} ${y} L${x2} ${y2}`;
      obj = new fabric.Path(d, {
        fill: null,
        stroke: stroke || "#101f68",
        strokeWidth: strokeWidth || 3,
        strokeLineCap: "round",
        strokeLineJoin: "round"
      });
      break;
    }
    case "speech":
      obj = new fabric.Path(SPEECH_PATH, { ...base, strokeWidth, left: x, top: y, scaleX: w / BASE, scaleY: h / BASE });
      break;
    case "text": {
      obj = new fabric.Textbox(String(options.text || "Text"), {
        left: x,
        top: y,
        width: Math.max(80, Number(options.w) || 240),
        fontSize: Number(options.fontSize) || 32,
        fontWeight: 600,
        fontFamily: "Barlow Semi Condensed",
        fill: options.fill === undefined ? "#101f68" : options.fill,
        stroke: null,
        strokeWidth: 0,
        opacity: 1,
        textAlign: "left",
        styles: {}
      });
      break;
    }
    default:
      break;
  }
  if (!obj) return null;
  if (options.angle !== undefined) obj.set({ angle: Number(options.angle) || 0 });
  if (options.opacity !== undefined) obj.set({ opacity: Math.max(0, Math.min(1, Number(options.opacity))) });
  return applyMeta(obj, options.name || shapeDisplayName(kind), options);
}

// Rebuilds line/arrow paths while the user drags.
export function reshapeLineDraft(fabric, existing, kind, start, current) {
  const x2 = current.x;
  const y2 = current.y;
  const d = kind === "arrow"
    ? `M${start.x} ${start.y} L${x2} ${y2} M${x2 - 12} ${y2 - 4} L${x2} ${y2} L${x2 - 4} ${y2 - 12}`
    : `M${start.x} ${start.y} L${x2} ${y2}`;
  const path = new fabric.Path(d, {
    fill: null,
    stroke: existing.stroke || "#101f68",
    strokeWidth: existing.strokeWidth || 3,
    strokeLineCap: "round",
    strokeLineJoin: "round"
  });
  path.id = existing.id;
  path.name = existing.name || shapeDisplayName(kind);
  path.locked = false;
  path.setCoords();
  return path;
}

export function resizeDraftShape(fabric, obj, kind, start, current, { keepSquare = false } = {}) {
  if (!obj) return obj;
  let dx = current.x - start.x;
  let dy = current.y - start.y;
  if (keepSquare || kind === "circle") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  const left = Math.min(start.x, start.x + dx);
  const top = Math.min(start.y, start.y + dy);
  const width = Math.max(2, Math.abs(dx));
  const height = Math.max(2, Math.abs(dy));
  if (kind === "rect" || kind === "roundRect" || kind === "triangle") {
    obj.set({ left, top, width, height, scaleX: 1, scaleY: 1 });
    if (kind === "roundRect") {
      const r = Math.min(Math.max(4, Math.min(width, height) * 0.18), 60);
      obj.set({ rx: r, ry: r });
    }
  } else if (kind === "ellipse" || kind === "circle") {
    obj.set({ left, top, width, height, rx: width / 2, ry: height / 2, scaleX: 1, scaleY: 1 });
  } else if (kind === "polygon" || kind === "hexagon" || kind === "diamond" || kind === "star" || kind === "speech") {
    obj.set({ left, top, scaleX: width / BASE, scaleY: height / BASE });
  }
  obj.setCoords();
  return obj;
}

export function fitImageObject(fabric, image, { maxSize = 640, left = 0, top = 0 } = {}) {
  const naturalW = image.width || 1;
  const naturalH = image.height || 1;
  const scale = Math.min(1, maxSize / Math.max(naturalW, naturalH));
  image.set({ left, top, scaleX: scale, scaleY: scale, strokeWidth: 0 });
  return applyMeta(image, "Image");
}

export { applyMeta };


