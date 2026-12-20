import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SCALE,
  MIN_SCALE,
  clampScale,
  createView,
  fitBox,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAtView
} from "../js/viewport.js";

test("clampScale enforces bounds and defaults invalid input to 1", () => {
  assert.equal(clampScale(MIN_SCALE / 2), MIN_SCALE);
  assert.equal(clampScale(MAX_SCALE * 2), MAX_SCALE);
  assert.equal(clampScale("abc"), 1);
  assert.equal(clampScale(NaN), 1);
  assert.equal(clampScale(0.75), 0.75);
});

test("worldToScreen and screenToWorld are inverses", () => {
  const view = { tx: 35, ty: -12, scale: 1.5 };
  const screen = worldToScreen(view, 100, 40);
  assert.deepEqual(screen, { x: 185, y: 48 });
  assert.deepEqual(screenToWorld(view, 185, 48), { x: 100, y: 40 });
});

test("fitBox centers content inside the available area with padding", () => {
  assert.deepEqual(fitBox(null, 800, 600), createView());
  assert.deepEqual(fitBox({ x: 0, y: 0, w: 0, h: 10 }, 800, 600), createView());

  const view = fitBox({ x: 100, y: 50, w: 400, h: 200 }, 800, 600, 50);
  // Available: 700 x 500 => scale = min(1.75, 2.5) = 1.75
  assert.equal(view.scale, 1.75);
  const topLeft = worldToScreen(view, 100, 50);
  assert.equal(topLeft.x, (800 - 400 * 1.75) / 2);
  assert.equal(topLeft.y, (600 - 200 * 1.75) / 2);

  // Very large content is clamped to MIN_SCALE.
  const huge = fitBox({ x: 0, y: 0, w: 100000, h: 100000 }, 800, 600);
  assert.equal(huge.scale, MIN_SCALE);
});

test("zoomAtView keeps the world point under the cursor fixed and clamps scale", () => {
  const view = { tx: 20, ty: 10, scale: 1 };
  const before = screenToWorld(view, 300, 200);
  const zoomed = zoomAtView(view, 2, 300, 200);
  const after = screenToWorld(zoomed, 300, 200);
  assert.equal(zoomed.scale, 2);
  assert.equal(Math.abs(after.x - before.x) < 1e-9, true);
  assert.equal(Math.abs(after.y - before.y) < 1e-9, true);

  const clamped = zoomAtView({ tx: 0, ty: 0, scale: MAX_SCALE }, 2, 100, 100);
  assert.equal(clamped.scale, MAX_SCALE);
  assert.equal(zoomAtView({ tx: 0, ty: 0, scale: MAX_SCALE }, 2, 100, 100).tx, 0);
});

test("visibleWorldRect covers the screen viewport", () => {
  const view = { tx: 100, ty: 50, scale: 2 };
  assert.deepEqual(visibleWorldRect(view, 800, 600), { x: -50, y: -25, w: 400, h: 300 });
});
