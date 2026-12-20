// Fabric.js adapter: the single place that touches the Fabric engine API.
// Business logic (store, inspector, geometry, export) talks to these helpers.

import { uid } from "../../../_shared/js/util.js";
import { OBJECT_EXTRA_PROPS, sanitizeObject } from "../model.js";
import { shapeDisplayName as defaultShapeName, fitImageObject } from "./shapes.js";
import { loadFabric, loadPolygonClipping } from "./loader.js";

let fabricRef = null;
let clippingRef = null;

export async function initEngine() {
  fabricRef = await loadFabric();
  return fabricRef;
}

export function getFabric() {
  if (!fabricRef) fabricRef = window.fabric || null;
  if (!fabricRef) throw new Error("fabric_unavailable");
  return fabricRef;
}

export async function getPolygonClipping() {
  if (!clippingRef) clippingRef = await loadPolygonClipping();
  return clippingRef;
}

export function createFabricCanvas(element, options = {}) {
  const fabric = getFabric();
  return new fabric.Canvas(element, {
    selection: true,
    preserveObjectStacking: true,
    stopContextMenu: true,
    fireRightClick: false,
    uniformScaling: false,
    targetFindTolerance: 4,
    selectionColor: "rgba(40,119,245,0.1)",
    selectionBorderColor: "#2877f5",
    selectionLineWidth: 1,
    selectionDashArray: [4, 3],
    cornerColor: "#ffffff",
    cornerStrokeColor: "#2877f5",
    cornerStyle: "circle",
    cornerSize: 10,
    transparentCorners: false,
    borderColor: "#2877f5",
    borderScaleFactor: 1.4,
    padding: 2,
    rotatingPointOffset: 26,
    controlsAboveOverlay: true,
    imageSmoothingEnabled: true,
    ...options
  });
}

export function applyLockState(obj, locked) {
  const isLocked = Boolean(locked);
  obj.locked = isLocked;
  obj.selectable = !isLocked;
  obj.evented = !isLocked;
  obj.lockMovementX = isLocked;
  obj.lockMovementY = isLocked;
  obj.lockScalingX = isLocked;
  obj.lockScalingY = isLocked;
  obj.lockRotation = isLocked;
  obj.hasControls = !isLocked;
}

const TEXT_TYPES = new Set(["textbox", "i-text", "text"]);

// Fabric 5.3 Textbox.toObject() calls stylesToArray(this.styles, text) which
// crashes when styles is undefined. Older saved scenes and programmatic text
// creation could omit the key, so normalise it before serialization/enliven.
export function ensureTextStylesDeep(obj) {
  if (!obj) return obj;
  if (TEXT_TYPES.has(obj.type) && (!obj.styles || typeof obj.styles !== "object")) {
    obj.set("styles", {});
  }
  if (obj.type === "group" && typeof obj.getObjects === "function") {
    for (const child of obj.getObjects()) ensureTextStylesDeep(child);
  }
  return obj;
}

export function ensureObjectMeta(obj, raw = {}) {
  if (!obj.id) obj.id = typeof raw.id === "string" && raw.id ? raw.id : uid("obj");
  if (!obj.name) obj.name = raw.name || defaultShapeName(obj.type);
  obj.locked = Boolean(raw.locked ?? obj.locked);
  ensureTextStylesDeep(obj);
  applyLockState(obj, obj.locked);
  return obj;
}

export function ensureMetaDeep(obj) {
  ensureObjectMeta(obj);
  if (obj.type === "group" && typeof obj.getObjects === "function") {
    for (const child of obj.getObjects()) ensureMetaDeep(child);
  }
}

function enlivenSingle(fabric, raw) {
  return new Promise((resolve) => {
    fabric.util.enlivenObjects([raw], (objects) => resolve(objects && objects[0] ? objects[0] : null));
  });
}

export async function enlivenObjects(rawObjects) {
  const fabric = getFabric();
  const queue = [];
  for (const raw of rawObjects || []) {
    const clean = sanitizeObject(raw);
    if (!clean) continue;
    const copy = { ...clean };
    const clipRaw = copy.clipPath || null;
    if (clipRaw) delete copy.clipPath;
    queue.push({ raw: copy, clipRaw });
  }
  if (!queue.length) return [];
  const enlivened = await new Promise((resolve) => {
    fabric.util.enlivenObjects(queue.map((item) => item.raw), (objects) => resolve(objects || []));
  });
  const result = [];
  for (let i = 0; i < enlivened.length; i += 1) {
    const obj = enlivened[i];
    if (!obj) continue;
    ensureObjectMeta(obj, queue[i].raw);
    if (queue[i].clipRaw) {
      const clip = await enlivenSingle(fabric, sanitizeObject(queue[i].clipRaw));
      if (clip) {
        clip.set({ absolutePositioned: true });
        clip.selectable = false;
        clip.evented = false;
        obj.clipPath = clip;
      }
    }
    result.push(obj);
  }
  return result;
}

export function snapshotCanvas(canvas) {
  const objects = canvas.getObjects().filter((obj) => !obj.excludeFromExport);
  for (const obj of objects) {
    ensureTextStylesDeep(obj);
    ensureMetaDeep(obj);
  }
  const serialized = canvas.toObject(OBJECT_EXTRA_PROPS)?.objects || [];
  return JSON.parse(JSON.stringify(serialized.filter((obj) => obj && !obj.excludeFromExport)));
}

export async function rebuildCanvas(canvas, rawObjects) {
  canvas.discardActiveObject();
  for (const obj of canvas.getObjects().slice()) canvas.remove(obj);
  const objects = await enlivenObjects(rawObjects);
  for (const obj of objects) canvas.add(obj);
  canvas.requestRenderAll();
  return objects;
}

export function syncCanvasSize(canvas, width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (canvas.getWidth() === w && canvas.getHeight() === h) return;
  canvas.setDimensions({ width: w, height: h });
  canvas.requestRenderAll();
}

export function objectsById(canvas, id) {
  return canvas.getObjects().find((obj) => obj.id === id) || null;
}

export function orderedSelection(canvas, ids) {
  const wanted = new Set(ids);
  return canvas.getObjects().filter((obj) => wanted.has(obj.id));
}

export async function createImageObject(src, options = {}) {
  const fabric = getFabric();
  const image = await new Promise((resolve, reject) => {
    fabric.Image.fromURL(
      src,
      (img) => (img ? resolve(img) : reject(new Error("image_load_failed"))),
      { crossOrigin: null }
    );
  });
  return fitImageObject(fabric, image, options);
}

export async function importSvgString(svgText, artboard) {
  const fabric = getFabric();
  const loaded = await new Promise((resolve, reject) => {
    try {
      fabric.loadSVGFromString(svgText, (objects, options) => resolve({ objects: objects || [], options: options || {} }));
    } catch (error) {
      reject(error);
    }
  });
  const objects = loaded.objects.filter(Boolean);
  if (!objects.length) throw new Error("empty_svg");
  const target = artboard || { x: 0, y: 0, w: 1000, h: 700 };
  const margin = 0.86;
  if (objects.length === 1) {
    const obj = objects[0];
    ensureObjectMeta(obj);
    obj.setCoords();
    const bbox = obj.getBoundingRect(true, true);
    const scale = Math.min(1, (target.w * margin) / Math.max(1, bbox.width), (target.h * margin) / Math.max(1, bbox.height));
    if (scale < 1) {
      obj.set({ scaleX: (obj.scaleX || 1) * scale, scaleY: (obj.scaleY || 1) * scale });
      obj.setCoords();
    }
    const fitted = obj.getBoundingRect(true, true);
    const targetCx = target.x + target.w / 2;
    const targetCy = target.y + target.h / 2;
    obj.set({
      left: (obj.left || 0) + (targetCx - (fitted.left + fitted.width / 2)),
      top: (obj.top || 0) + (targetCy - (fitted.top + fitted.height / 2))
    });
    obj.setCoords();
    return [obj];
  }
  const group = fabric.util.groupSVGElements(objects, loaded.options);
  group.set({ left: 0, top: 0 });
  ensureObjectMeta(group, { name: "Imported SVG" });
  group.setCoords();
  const bbox = group.getBoundingRect(true, true);
  const scale = Math.min(1, (target.w * margin) / Math.max(1, bbox.width), (target.h * margin) / Math.max(1, bbox.height));
  group.set({ scaleX: scale, scaleY: scale });
  group.setCoords();
  const fitted = group.getBoundingRect(true, true);
  const targetCx = target.x + target.w / 2;
  const targetCy = target.y + target.h / 2;
  group.set({
    left: (group.left || 0) + (targetCx - (fitted.left + fitted.width / 2)),
    top: (group.top || 0) + (targetCy - (fitted.top + fitted.height / 2))
  });
  group.setCoords();
  return [group];
}

export async function renderArtboardCanvas(scene, artboard, { background = null } = {}) {
  const fabric = getFabric();
  const objects = await enlivenObjects(scene.objects);
  for (const obj of objects) {
    obj.set({ left: (obj.left || 0) - artboard.x, top: (obj.top || 0) - artboard.y });
    obj.setCoords();
  }
  const element = document.createElement("canvas");
  const canvas = new fabric.StaticCanvas(element, {
    width: Math.max(1, Math.round(artboard.w)),
    height: Math.max(1, Math.round(artboard.h)),
    renderOnAddRemove: false,
    enableRetinaScaling: false
  });
  if (background) {
    const bg = new fabric.Rect({
      left: 0,
      top: 0,
      width: canvas.width,
      height: canvas.height,
      fill: background,
      strokeWidth: 0,
      selectable: false,
      evented: false,
      objectCaching: false
    });
    canvas.add(bg);
  }
  for (const obj of objects) canvas.add(obj);
  canvas.renderAll();
  return canvas;
}

export function disposeStaticCanvas(canvas) {
  if (!canvas) return;
  try {
    canvas.dispose();
  } catch {
    /* already disposed */
  }
}


