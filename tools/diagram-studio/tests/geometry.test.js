import test from "node:test";
import assert from "node:assert/strict";
import {
  arrowPolygon,
  boundaryPoint,
  edgeGeometry,
  edgeMidpoint,
  nodeCenter,
  nodesBounds,
  selfLoopGeometry,
  sideAnchor,
  snapTo,
  wrapLabel
} from "../js/geometry.js";

const node = (overrides = {}) => ({ id: "a", x: 0, y: 0, w: 120, h: 60, ...overrides });

test("nodeCenter and nodesBounds use node rectangles", () => {
  assert.deepEqual(nodeCenter(node()), { x: 60, y: 30 });
  assert.equal(nodesBounds([]), null);
  const bounds = nodesBounds([node(), node({ x: 200, y: 100, w: 80, h: 40 })]);
  assert.deepEqual(bounds, { x: 0, y: 0, w: 280, h: 140 });
});

test("boundaryPoint returns the rectangle edge facing a target point", () => {
  const a = node();
  assert.deepEqual(boundaryPoint(a, 400, 30), { x: 120, y: 30, side: "right" });
  assert.deepEqual(boundaryPoint(a, -200, 30), { x: 0, y: 30, side: "left" });
  assert.deepEqual(boundaryPoint(a, 60, -200), { x: 60, y: 0, side: "top" });
  assert.deepEqual(boundaryPoint(a, 60, 400), { x: 60, y: 60, side: "bottom" });
  // Degenerate target equals the center: right midpoint is used.
  assert.deepEqual(boundaryPoint(a, 60, 30), { x: 120, y: 30, side: "right" });
});

test("sideAnchor returns midpoints of each side", () => {
  const a = node();
  assert.deepEqual(sideAnchor(a, "top"), { x: 60, y: 0, side: "top" });
  assert.deepEqual(sideAnchor(a, "bottom"), { x: 60, y: 60, side: "bottom" });
  assert.deepEqual(sideAnchor(a, "left"), { x: 0, y: 30, side: "left" });
  assert.deepEqual(sideAnchor(a, "right"), { x: 120, y: 30, side: "right" });
});

test("straight edges connect the facing boundaries", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 300, y: 0 });
  const geo = edgeGeometry({ routing: "straight" }, a, b);
  assert.equal(geo.start.side, "right");
  assert.equal(geo.end.side, "left");
  assert.equal(geo.d, "M 120 30 L 300 30");
  assert.equal(geo.startTravel, 0);
  assert.equal(geo.endTravel, 0);
  assert.deepEqual(edgeMidpoint({}, a, b), { x: 210, y: 30 });
});

test("curved edges emit a cubic Bezier bulging outward", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 300, y: 120 });
  const geo = edgeGeometry({ routing: "curved" }, a, b);
  assert.match(geo.d, /^M .+ C .+, .+, .+$/);
  assert.equal(geo.start.side, "right");
  assert.equal(geo.start.x, 120);
  assert.equal(geo.start.y, 54);
});

test("orthogonal edges use side anchors and midpoint elbows", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 300, y: 20 });
  const horizontal = edgeGeometry({ routing: "orthogonal" }, a, b);
  assert.equal(horizontal.start.side, "right");
  assert.equal(horizontal.end.side, "left");
  assert.equal(horizontal.d.split(" ").filter((part) => part === "L" || part === "M").length, 4);
  assert.match(horizontal.d, /L 210 30 L 210 50 L 300 50/);

  const c = node({ id: "c", x: 0, y: 300 });
  const vertical = edgeGeometry({ routing: "orthogonal" }, a, c);
  assert.equal(vertical.start.side, "bottom");
  assert.equal(vertical.end.side, "top");
  assert.match(vertical.d, /M 60 60 L 60 180 L 60 180 L 60 300/);
});

test("self loops return a cubic path and midpoint offset", () => {
  const a = node();
  const geo = edgeGeometry({ routing: "straight" }, a, a);
  assert.match(geo.d, /^M .+ C .+, .+, .+$/);
  assert.deepEqual(geo.start, { x: 120, y: 30 });
  assert.equal(geo.end.x, 120 * 0.72);
  assert.deepEqual(edgeMidpoint({}, a, a), { x: 154, y: -20 });
  assert.deepEqual(selfLoopGeometry(a), geo);
});

test("edgeGeometry degrades gracefully when an endpoint is missing", () => {
  assert.deepEqual(edgeGeometry({ routing: "straight" }, node(), null), { d: "", start: null, end: null, startTravel: 0, endTravel: 0 });
  assert.deepEqual(edgeMidpoint({}, null, null), { x: 0, y: 0 });
});

test("arrowPolygon draws a triangle behind the tip", () => {
  const points = arrowPolygon(100, 50, 0, 10).split(" ").map((pair) => pair.split(",").map(Number));
  assert.equal(points.length, 3);
  assert.deepEqual(points[0], [100, 50]);
  // Both base points lie to the left of the tip (traveling rightward).
  assert.equal(points[1][0] < 100, true);
  assert.equal(points[2][0] < 100, true);
  // Symmetric around the travel axis.
  assert.equal(Math.abs(points[1][1] - 50), Math.abs(points[2][1] - 50));
});

test("wrapLabel splits by words, characters and explicit newlines, capped at 8 lines", () => {
  assert.deepEqual(wrapLabel("", 100), []);
  assert.deepEqual(wrapLabel("Xin chào thế giới", 90, 13), ["Xin chào", "thế giới"]);
  assert.deepEqual(wrapLabel("aaaa\nbbbb", 200), ["aaaa", "bbbb"]);
  const long = wrapLabel("x".repeat(50), 60, 13);
  assert.equal(long.every((line) => line.length <= Math.max(4, Math.floor((60 - 12) / (13 * 0.56)))), true);
  const capped = wrapLabel(Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n"), 400);
  assert.equal(capped.length, 8);
});

test("snapTo rounds to the grid step and ignores non-positive steps", () => {
  assert.equal(snapTo(13, 8), 16);
  assert.equal(snapTo(11, 8), 8);
  assert.equal(Math.abs(snapTo(-3, 8)), 0);
  assert.equal(snapTo(13.4, 0), 13.4);
  assert.equal(snapTo(13.4, -5), 13.4);
});
