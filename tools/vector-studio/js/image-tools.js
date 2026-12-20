// Image processing helpers for Vector Studio: Fabric filters, pixel crop/rotate
// and simple threshold bitmap tracing (contour extraction -> vector path).

import { clamp, uid } from "../../_shared/js/util.js";
import { applyMatrix, simplifyPoints } from "./engine/path.js";
import { getFabric } from "./engine/fabric-adapter.js";

export function readImageFilterState(obj) {
  const state = { brightness: 0, contrast: 0, saturation: 0, grayscale: false, blur: 0, hue: 0, invert: false, sepia: false };
  const list = Array.isArray(obj.filters) ? obj.filters : [];
  for (const filter of list) {
    const type = filter?.type;
    if (type === "Brightness") state.brightness = Number(filter.brightness) || 0;
    else if (type === "Contrast") state.contrast = Number(filter.contrast) || 0;
    else if (type === "Saturation") state.saturation = Number(filter.saturation) || 0;
    else if (type === "Grayscale") state.grayscale = true;
    else if (type === "Blur") state.blur = Number(filter.blur) || 0;
    else if (type === "HueRotation") state.hue = Number(filter.rotation) || 0;
    else if (type === "Invert") state.invert = true;
    else if (type === "Sepia") state.sepia = true;
  }
  return state;
}

export function applyImageFilters(obj, state) {
  const fabric = getFabric();
  const filters = fabric.Image.filters;
  const list = [];
  const brightness = clamp(Number(state.brightness) || 0, -1, 1);
  const contrast = clamp(Number(state.contrast) || 0, -1, 1);
  const saturation = clamp(Number(state.saturation) || 0, -1, 1);
  const blur = clamp(Number(state.blur) || 0, 0, 1);
  const hue = clamp(Number(state.hue) || 0, -180, 180);
  if (brightness) list.push(new filters.Brightness({ brightness }));
  if (contrast) list.push(new filters.Contrast({ contrast }));
  if (saturation) list.push(new filters.Saturation({ saturation }));
  if (state.grayscale) list.push(new filters.Grayscale({ mode: "average" }));
  if (blur) list.push(new filters.Blur({ blur }));
  if (hue) list.push(new filters.HueRotation({ rotation: hue }));
  if (state.invert) list.push(new filters.Invert());
  if (state.sepia) list.push(new filters.Sepia());
  obj.filters = list;
  obj.applyFilters();
  if (typeof obj.setCoords === "function") obj.setCoords();
  return obj;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image_load_failed"));
    img.src = src;
  });
}

function cloneImageMeta(source, target, overrides = {}) {
  const props = {
    id: source.id || uid("obj"),
    name: source.name || "Image",
    angle: source.angle || 0,
    opacity: source.opacity ?? 1,
    flipX: Boolean(source.flipX),
    flipY: Boolean(source.flipY),
    stroke: source.stroke || null,
    strokeWidth: source.strokeWidth || 0,
    shadow: source.shadow || null,
    visible: source.visible !== false,
    locked: Boolean(source.locked)
  };
  target.set({ ...props, ...overrides });
  target.id = props.id;
  target.name = props.name;
  target.locked = props.locked;
  if (source.filters && source.filters.length) {
    target.filters = source.filters.map((filter) => (typeof filter.clone === "function" ? filter.clone() : filter));
    target.applyFilters();
  }
  target.setCoords();
  return target;
}

function fabricImageFromDataUrl(dataUrl) {
  const fabric = getFabric();
  return new Promise((resolve, reject) => {
    fabric.Image.fromURL(dataUrl, (img) => (img ? resolve(img) : reject(new Error("image_load_failed"))), { crossOrigin: null });
  });
}

export async function cropImageObject(obj, region) {
  const img = await loadImageElement(obj.getSrc());
  const naturalW = obj.width || img.naturalWidth || 1;
  const naturalH = obj.height || img.naturalHeight || 1;
  const x = clamp(Math.round(Number(region.x) || 0), 0, naturalW - 1);
  const y = clamp(Math.round(Number(region.y) || 0), 0, naturalH - 1);
  const w = clamp(Math.round(Number(region.width) || naturalW - x), 1, naturalW - x);
  const h = clamp(Math.round(Number(region.height) || naturalH - y), 1, naturalH - y);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  const newImage = await fabricImageFromDataUrl(canvas.toDataURL("image/png"));
  const scaleX = obj.scaleX || 1;
  const scaleY = obj.scaleY || 1;
  const angle = ((obj.angle || 0) * Math.PI) / 180;
  const offsetX = x * scaleX;
  const offsetY = y * scaleY;
  const rotatedX = offsetX * Math.cos(angle) - offsetY * Math.sin(angle);
  const rotatedY = offsetX * Math.sin(angle) + offsetY * Math.cos(angle);
  return cloneImageMeta(obj, newImage, {
    left: (obj.left || 0) + rotatedX,
    top: (obj.top || 0) + rotatedY,
    scaleX,
    scaleY
  });
}

export async function rotateImageObject(obj, direction = 1) {
  const img = await loadImageElement(obj.getSrc());
  const naturalW = obj.width || img.naturalWidth || 1;
  const naturalH = obj.height || img.naturalHeight || 1;
  const canvas = document.createElement("canvas");
  canvas.width = naturalH;
  canvas.height = naturalW;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  if (direction >= 0) {
    ctx.translate(canvas.width, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(0, canvas.height);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(img, 0, 0);
  const newImage = await fabricImageFromDataUrl(canvas.toDataURL("image/png"));
  const scaleX = obj.scaleX || 1;
  const scaleY = obj.scaleY || 1;
  const oldCenterX = (obj.left || 0) + (naturalW * scaleX) / 2;
  const oldCenterY = (obj.top || 0) + (naturalH * scaleY) / 2;
  const newW = naturalH * scaleX;
  const newH = naturalW * scaleY;
  return cloneImageMeta(obj, newImage, {
    left: oldCenterX - newW / 2,
    top: oldCenterY - newH / 2,
    scaleX,
    scaleY
  });
}

// Threshold bitmap trace: builds pixel-boundary loops and converts them into a
// world-space even-odd path. Returns path data, contour count and normalised
// rings (0..1) for the preview dialog.
export async function traceImageObject(obj, { threshold = 128, tolerance = 1.2, maxSize = 220, invert = false } = {}) {
  const img = await loadImageElement(obj.getSrc());
  const naturalW = obj.width || img.naturalWidth || 1;
  const naturalH = obj.height || img.naturalHeight || 1;
  const scale = Math.min(1, maxSize / Math.max(naturalW, naturalH));
  const pw = Math.max(2, Math.round(naturalW * scale));
  const ph = Math.max(2, Math.round(naturalH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = pw;
  canvas.height = ph;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.drawImage(img, 0, 0, pw, ph);
  const data = ctx.getImageData(0, 0, pw, ph).data;
  const fg = new Uint8Array(pw * ph);
  for (let i = 0; i < pw * ph; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3];
    if (a < 40) {
      fg[i] = 0;
      continue;
    }
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    fg[i] = invert ? (lum > threshold ? 1 : 0) : lum < threshold ? 1 : 0;
  }
  const stride = ph + 1;
  const keyOf = (x, y) => x * stride + y;
  const edges = new Map();
  const addEdge = (x1, y1, x2, y2) => {
    const k = keyOf(x1, y1);
    let list = edges.get(k);
    if (!list) {
      list = [];
      edges.set(k, list);
    }
    list.push([x2, y2]);
  };
  for (let y = 0; y < ph; y += 1) {
    for (let x = 0; x < pw; x += 1) {
      if (!fg[y * pw + x]) continue;
      if (y === 0 || !fg[(y - 1) * pw + x]) addEdge(x, y, x + 1, y);
      if (x === pw - 1 || !fg[y * pw + x + 1]) addEdge(x + 1, y, x + 1, y + 1);
      if (y === ph - 1 || !fg[(y + 1) * pw + x]) addEdge(x + 1, y + 1, x, y + 1);
      if (x === 0 || !fg[y * pw + x - 1]) addEdge(x, y + 1, x, y);
    }
  }
  const loops = [];
  let guard = 0;
  while (edges.size && guard < 4000) {
    guard += 1;
    const startKey = edges.keys().next().value;
    const sx = Math.floor(startKey / stride);
    const sy = startKey % stride;
    const points = [[sx, sy]];
    let cx = sx;
    let cy = sy;
    let closed = false;
    for (let step = 0; step < 400000; step += 1) {
      const k = keyOf(cx, cy);
      const list = edges.get(k);
      if (!list || !list.length) break;
      const [nx, ny] = list.pop();
      if (!list.length) edges.delete(k);
      cx = nx;
      cy = ny;
      if (cx === sx && cy === sy) {
        closed = true;
        break;
      }
      points.push([cx, cy]);
    }
    if (closed && points.length >= 4) loops.push(points);
  }
  const matrix = obj.calcTransformMatrix();
  const normalizedLoops = [];
  const worldParts = [];
  let totalPoints = 0;
  for (const loop of loops) {
    const simplified = simplifyPoints([...loop, loop[0]], Math.max(0.2, Number(tolerance) || 1.2)).slice(0, -1);
    if (simplified.length < 3) continue;
    normalizedLoops.push(simplified.map(([x, y]) => [x / pw, y / ph]));
    const world = simplified.map(([x, y]) => {
      const localX = (x / pw) * naturalW - naturalW / 2;
      const localY = (y / ph) * naturalH - naturalH / 2;
      return applyMatrix(matrix, localX, localY);
    });
    totalPoints += world.length;
    const coords = world.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`);
    worldParts.push(`M${coords[0]} ${coords.slice(1).map((c) => `L${c}`).join(" ")} Z`);
  }
  return { d: worldParts.join(" "), contours: normalizedLoops.length, points: totalPoints, rings: normalizedLoops };
}


