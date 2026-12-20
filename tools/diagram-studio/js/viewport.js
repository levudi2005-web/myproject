// Canvas viewport math: world <-> screen transforms, fit and cursor-anchored zoom.
// view = { tx, ty, scale } where screen = world * scale + (tx, ty).

export const MIN_SCALE = 0.15;
export const MAX_SCALE = 3;

export function clampScale(scale) {
  const num = Number(scale);
  if (!Number.isFinite(num)) return 1;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, num));
}

export function createView() {
  return { tx: 0, ty: 0, scale: 1 };
}

export function worldToScreen(view, x, y) {
  return { x: x * view.scale + view.tx, y: y * view.scale + view.ty };
}

export function screenToWorld(view, sx, sy) {
  return { x: (sx - view.tx) / view.scale, y: (sy - view.ty) / view.scale };
}

export function fitBox(box, availWidth, availHeight, padding = 48) {
  if (!box || !(box.w > 0) || !(box.h > 0)) return createView();
  const availW = Math.max(40, availWidth - padding * 2);
  const availH = Math.max(40, availHeight - padding * 2);
  const scale = clampScale(Math.min(availW / box.w, availH / box.h));
  const tx = (availWidth - box.w * scale) / 2 - box.x * scale;
  const ty = (availHeight - box.h * scale) / 2 - box.y * scale;
  return { tx, ty, scale };
}

export function zoomAtView(view, factor, screenX, screenY) {
  const nextScale = clampScale(view.scale * factor);
  if (nextScale === view.scale) return view;
  const world = screenToWorld(view, screenX, screenY);
  return {
    tx: screenX - world.x * nextScale,
    ty: screenY - world.y * nextScale,
    scale: nextScale
  };
}

export function visibleWorldRect(view, width, height) {
  const topLeft = screenToWorld(view, 0, 0);
  const bottomRight = screenToWorld(view, width, height);
  return { x: topLeft.x, y: topLeft.y, w: bottomRight.x - topLeft.x, h: bottomRight.y - topLeft.y };
}
