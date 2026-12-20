// Built-in asset library and assets panel for Vector Studio.
// Icons reuse the project's own stroke icon set (shared/icons-data.js). Custom
// arrows, symbols and decorations are original path data authored for USaD.

import { ICON_PATHS } from "../../_shared/js/icons-data.js";
import { uid, clone } from "../../_shared/js/util.js";
import { createShape } from "./engine/shapes.js";
import { parsePathData, segmentsBounds, transformSegments, segmentsToPathData } from "./engine/path.js";

const USER_ASSETS_KEY = "usad_vector_user_assets_v1";
const FAVORITES_KEY = "usad_vector_favorites_v1";

const ICON_NAMES = [
  "plus", "check", "close", "star", "search", "info", "warning", "success", "help",
  "folder", "projects", "save", "download", "upload", "image", "palette", "layout",
  "lock", "eye", "copy", "text", "filter", "sort", "duplicate", "trash", "arrow"
];

const CUSTOM_ASSETS = [
  { id: "arrow-straight", category: "arrows", name: "Straight arrow", strokeOnly: true, d: "M8 50 H86 M70 34 L86 50 L70 66" },
  { id: "arrow-double", category: "arrows", name: "Double arrow", strokeOnly: true, d: "M8 50 H86 M22 34 L8 50 L22 66 M70 34 L86 50 L70 66" },
  { id: "arrow-curved", category: "arrows", name: "Curved arrow", strokeOnly: true, d: "M8 74 C28 20 62 20 86 48 M70 34 L86 48 L68 58" },
  { id: "arrow-elbow", category: "arrows", name: "Elbow arrow", strokeOnly: true, d: "M10 76 V46 H82 M68 32 L82 46 L68 60" },
  { id: "arrow-circle", category: "arrows", name: "Cycle arrow", strokeOnly: true, d: "M78 50 A28 28 0 1 1 66 28 M66 12 V28 H82" },
  { id: "arrow-chevron", category: "arrows", name: "Chevron", strokeOnly: true, d: "M14 36 L50 66 L86 36" },
  { id: "arrow-block", category: "arrows", name: "Block arrow", d: "M8 36 H62 V20 L92 50 L62 80 V64 H8 Z" },
  { id: "arrow-dashed", category: "arrows", name: "Dashed arrow", strokeOnly: true, d: "M8 50 H22 M30 50 H44 M52 50 H66 M74 50 H88 M76 36 L90 50 L76 64" },
  { id: "arrow-loop", category: "arrows", name: "Loop arrow", strokeOnly: true, d: "M24 78 C8 58 16 26 44 20 C68 14 90 30 90 52 M78 40 L90 52 L102 40" },
  { id: "arrow-triple", category: "arrows", name: "Triple up arrows", strokeOnly: true, d: "M24 84 V22 M14 34 L24 22 L34 34 M50 84 V22 M40 34 L50 22 L60 34 M76 84 V22 M66 34 L76 22 L86 34" },
  { id: "sym-check-badge", category: "symbols", name: "Check badge", d: "M50 6 61 20 79 18 82 36 96 46 86 62 88 80 70 84 58 96 44 86 26 90 18 74 6 62 16 46 12 28 30 24Z" },
  { id: "sym-heart", category: "symbols", name: "Heart", d: "M50 86 C18 62 8 44 14 30 20 18 36 16 50 32 64 16 80 18 86 30 92 44 82 62 50 86Z" },
  { id: "sym-cloud", category: "symbols", name: "Cloud", d: "M28 74 A16 16 0 0 1 30 42 22 22 0 0 1 72 40 16 16 0 0 1 74 74Z" },
  { id: "sym-bolt", category: "symbols", name: "Bolt", d: "M56 6 24 54 H46 L40 94 78 42 H54Z" },
  { id: "sym-shield", category: "symbols", name: "Shield", d: "M50 6 86 20 V50 C86 72 70 86 50 94 30 86 14 72 14 50 V20Z" },
  { id: "sym-pin", category: "symbols", name: "Location pin", d: "M50 6 A26 26 0 0 1 76 32 C76 54 50 94 50 94 50 94 24 54 24 32 A26 26 0 0 1 50 6Z M50 22 A10 10 0 1 0 50 42 10 10 0 0 0 50 22Z" },
  { id: "sym-chat", category: "symbols", name: "Chat bubble", d: "M14 16 H86 A8 8 0 0 1 94 24 V62 A8 8 0 0 1 86 70 H48 L28 90 V70 H14 A8 8 0 0 1 6 62 V24 A8 8 0 0 1 14 16Z" },
  { id: "sym-bell", category: "symbols", name: "Bell", d: "M50 8 C30 8 22 26 22 44 C22 58 14 62 14 72 H86 C86 62 78 58 78 44 C78 26 70 8 50 8Z M40 78 A10 10 0 0 0 60 78" },
  { id: "sym-trophy", category: "symbols", name: "Trophy", d: "M30 10 H70 V38 C70 54 60 64 50 64 40 64 30 54 30 38Z M30 18 H14 V28 C14 38 22 42 30 42 M70 18 H86 V28 C86 38 78 42 70 42 M50 64 V82 M34 88 H66" },
  { id: "sym-target", category: "symbols", name: "Target", strokeOnly: true, d: "M50 8 A42 42 0 1 0 50 92 A42 42 0 1 0 50 8 Z M50 24 A26 26 0 1 0 50 76 A26 26 0 1 0 50 24 Z M50 40 A10 10 0 1 0 50 60 A10 10 0 1 0 50 40 Z M50 50 L84 16" },
  { id: "sym-flag", category: "symbols", name: "Flag", strokeOnly: true, d: "M24 88 V12 M24 16 H78 L64 32 L78 48 H24" },
  { id: "sym-cart", category: "symbols", name: "Shopping cart", strokeOnly: true, d: "M8 16 H20 L30 66 H78 L88 30 H24 M36 78 A6 6 0 1 0 36 90 A6 6 0 1 0 36 78 Z M68 78 A6 6 0 1 0 68 90 A6 6 0 1 0 68 78 Z" },
  { id: "sym-gift", category: "symbols", name: "Gift", strokeOnly: true, d: "M12 38 H88 V58 H12 Z M18 58 H82 V88 H18 Z M50 38 V88 M50 38 C38 38 28 30 30 22 C34 12 48 20 50 38 M50 38 C62 38 72 30 70 22 C66 12 52 20 50 38" },
  { id: "sym-leaf", category: "symbols", name: "Leaf", strokeOnly: true, d: "M14 86 C14 44 36 16 86 14 C84 62 58 86 14 86 Z M24 78 C42 58 60 40 76 24" },
  { id: "deco-sparkle", category: "decorations", name: "Sparkle", d: "M50 4 C54 32 68 46 96 50 68 54 54 68 50 96 46 68 32 54 4 50 32 46 46 32 50 4Z" },
  { id: "deco-blob", category: "decorations", name: "Blob", d: "M52 8 C78 8 94 24 92 48 90 70 74 92 48 92 24 92 8 76 10 54 12 30 26 8 52 8Z" },
  { id: "deco-wave", category: "decorations", name: "Wave", strokeOnly: true, d: "M4 60 C20 30 36 30 52 60 S84 90 96 60" },
  { id: "deco-burst", category: "decorations", name: "Burst", d: "M50 4 60 32 88 20 72 44 96 58 68 64 74 92 50 74 26 92 32 64 4 58 28 44 12 20 40 32Z" },
  { id: "deco-rings", category: "decorations", name: "Rings", strokeOnly: true, d: "M32 50 A18 18 0 1 0 68 50 18 18 0 1 0 32 50 M16 50 A34 34 0 1 0 84 50 34 34 0 1 0 16 50" },
  { id: "deco-plus", category: "decorations", name: "Plus mark", strokeOnly: true, d: "M50 18 V82 M18 50 H82" },
  { id: "deco-dots", category: "decorations", name: "Dot grid", d: "M18 18 H24 V24 H18 Z M46 18 H52 V24 H46 Z M74 18 H80 V24 H74 Z M18 46 H24 V52 H18 Z M46 46 H52 V52 H46 Z M74 46 H80 V52 H74 Z M18 74 H24 V80 H18 Z M46 74 H52 V80 H46 Z M74 74 H80 V80 H74 Z" },
  { id: "deco-ribbon", category: "decorations", name: "Ribbon", d: "M10 26 H74 L62 50 L74 74 H10 L22 50 Z" },
  { id: "deco-sun", category: "decorations", name: "Sun rays", strokeOnly: true, d: "M50 34 A16 16 0 1 0 50 66 A16 16 0 1 0 50 34 Z M50 8 V20 M50 80 V92 M8 50 H20 M80 50 H92 M20 20 L28 28 M72 72 L80 80 M80 20 L72 28 M28 72 L20 80" },
  { id: "deco-swoosh", category: "decorations", name: "Swoosh", strokeOnly: true, d: "M6 70 C26 34 48 34 62 54 C72 68 84 68 94 44" },
  { id: "deco-stripe", category: "decorations", name: "Diagonal stripes", d: "M6 24 H20 L42 76 H28 Z M30 24 H44 L66 76 H52 Z M54 24 H68 L90 76 H76 Z" }
];

const UI_ASSETS = [
  { id: "ui-browser", category: "ui", name: "Browser window", strokeOnly: true, d: "M8 16 H92 V84 H8 Z M8 34 H92 M16 25 H18 M25 25 H27 M34 25 H36" },
  { id: "ui-phone", category: "ui", name: "Phone frame", strokeOnly: true, d: "M30 6 H70 Q80 6 80 16 V84 Q80 94 70 94 H30 Q20 94 20 84 V16 Q20 6 30 6 Z M42 80 H58" },
  { id: "ui-card", category: "ui", name: "UI card", strokeOnly: true, d: "M8 18 H92 V82 H8 Z M16 30 H54 V52 H16 Z M62 32 H82 M62 42 H82 M16 64 H80 M16 74 H62" },
  { id: "ui-play", category: "ui", name: "Play button", strokeOnly: true, d: "M50 8 A42 42 0 1 0 50 92 A42 42 0 1 0 50 8 Z M41 33 L69 50 L41 67 Z" },
  { id: "ui-toggle", category: "ui", name: "Toggle switch", strokeOnly: true, d: "M16 34 H84 A16 16 0 0 1 84 66 H16 A16 16 0 0 1 16 34 Z M66 42 A8 8 0 1 0 66 58 A8 8 0 1 0 66 42 Z" },
  { id: "ui-wifi", category: "ui", name: "Wi-Fi", strokeOnly: true, d: "M14 38 C36 18 64 18 86 38 M26 52 C42 38 58 38 74 52 M38 66 C46 58 54 58 62 66 M50 80 H52" },
  { id: "ui-cursor", category: "ui", name: "Cursor", d: "M30 12 L74 52 L54 56 L64 82 L50 88 L40 62 L28 78 Z" },
  { id: "ui-layout", category: "ui", name: "App layout", strokeOnly: true, d: "M10 14 H90 V86 H10 Z M10 34 H90 M38 34 V86 M46 46 H80 M46 58 H72 M46 70 H76" }
];

const SHAPE_ASSETS = [
  { id: "shape-rect", category: "shapes", name: "Rectangle", shape: "rect" },
  { id: "shape-roundRect", category: "shapes", name: "Rounded rectangle", shape: "roundRect" },
  { id: "shape-ellipse", category: "shapes", name: "Ellipse", shape: "ellipse" },
  { id: "shape-circle", category: "shapes", name: "Circle", shape: "circle" },
  { id: "shape-triangle", category: "shapes", name: "Triangle", shape: "triangle" },
  { id: "shape-polygon", category: "shapes", name: "Polygon", shape: "polygon" },
  { id: "shape-hexagon", category: "shapes", name: "Hexagon", shape: "hexagon" },
  { id: "shape-star", category: "shapes", name: "Star", shape: "star" },
  { id: "shape-diamond", category: "shapes", name: "Diamond", shape: "diamond" },
  { id: "shape-speech", category: "shapes", name: "Speech bubble", shape: "speech" }
];

export const ASSET_CATEGORIES = ["shapes", "icons", "arrows", "symbols", "decorations", "ui", "user"];

export function builtinAssets() {
  const shapes = SHAPE_ASSETS.map((asset) => ({ ...asset, kind: "shape", keywords: `${asset.name} shape` }));
  const icons = ICON_NAMES.filter((name) => ICON_PATHS[name]).map((name) => {
    const def = ICON_PATHS[name];
    const d = (Array.isArray(def) ? def : [def]).join(" ");
    return {
      id: `icon-${name}`,
      category: "icons",
      kind: "path",
      name: name.charAt(0).toUpperCase() + name.slice(1),
      keywords: `icon ${name}`,
      d,
      viewBox: 24,
      strokeOnly: true
    };
  });
  const custom = CUSTOM_ASSETS.map((asset) => ({
    ...asset,
    kind: "path",
    viewBox: 100,
    keywords: `${asset.name} ${asset.category}`
  }));
  const ui = UI_ASSETS.map((asset) => ({
    ...asset,
    kind: "path",
    viewBox: 100,
    keywords: `${asset.name} ui mockup interface ${asset.id}`
  }));
  return [...shapes, ...icons, ...custom, ...ui];
}

export function loadUserAssets() {
  try {
    const raw = localStorage.getItem(USER_ASSETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === "string" && Array.isArray(item.objects))
      .slice(0, 24)
      .map((item) => ({
        id: item.id,
        category: "user",
        kind: "user",
        name: String(item.name || "Asset").slice(0, 80),
        keywords: `user ${item.name || ""}`,
        objects: item.objects
      }));
  } catch {
    return [];
  }
}

function persistUserAssets(list) {
  try {
    localStorage.setItem(USER_ASSETS_KEY, JSON.stringify(list.slice(0, 24)));
    return true;
  } catch {
    return false;
  }
}

export function saveUserAsset(name, objects) {
  const list = loadUserAssets().map((asset) => ({ id: asset.id, name: asset.name, objects: asset.objects }));
  const record = {
    id: uid("asset"),
    name: String(name || "Asset").slice(0, 80),
    objects: objects.slice(0, 50)
  };
  list.unshift(record);
  const ok = persistUserAssets(list);
  return ok ? { ...record, category: "user", kind: "user", keywords: record.name } : null;
}

export function deleteUserAsset(id) {
  const list = loadUserAssets()
    .filter((asset) => asset.id !== id)
    .map((asset) => ({ id: asset.id, name: asset.name, objects: asset.objects }));
  persistUserAssets(list);
}

export function loadFavoriteAssets() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function persistFavorites(set) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...set].slice(0, 200)));
  } catch {
    /* ignore quota errors */
  }
}

function normalizePathAsset(fabric, asset, size) {
  const segments = parsePathData(asset.d);
  const bounds = segmentsBounds(segments);
  const normalized = transformSegments(segments, [1, 0, 0, 1, -bounds.left, -bounds.top]);
  const d = segmentsToPathData(normalized, 2);
  const scale = size / Math.max(1, bounds.width, bounds.height);
  const obj = new fabric.Path(d, {
    fill: asset.strokeOnly ? null : "#2877f5",
    stroke: asset.strokeOnly ? "#101f68" : null,
    strokeWidth: asset.strokeOnly ? 2.4 / scale : 0,
    strokeLineCap: "round",
    strokeLineJoin: "round",
    left: 0,
    top: 0
  });
  obj.set({ scaleX: scale, scaleY: scale });
  return obj;
}

// Creates Fabric objects for an asset, centred around {x, y}.
export async function createAssetObjects(asset, { x = 0, y = 0, size = 140, enlivenObjects } = {}) {
  const fabric = window.fabric;
  if (!fabric) throw new Error("fabric_unavailable");
  let objects = [];
  if (asset.kind === "shape") {
    const obj = createShape(fabric, asset.shape, { x: 0, y: 0, w: size, h: size * 0.8, fill: "#2877f5" });
    if (obj) objects = [obj];
  } else if (asset.kind === "path") {
    objects = [normalizePathAsset(fabric, asset, size)];
  } else if (asset.kind === "user" && enlivenObjects) {
    objects = await enlivenObjects(clone(asset.objects));
  }
  for (const obj of objects) {
    obj.id = uid("obj");
    obj.name = asset.name || "Asset";
    obj.locked = false;
    obj.setCoords();
    const w = obj.getScaledWidth();
    const h = obj.getScaledHeight();
    obj.set({ left: x - w / 2, top: y - h / 2 });
    obj.setCoords();
  }
  return objects;
}

export function saveFavoriteAssets(set) {
  persistFavorites(set);
}

export { clone };
