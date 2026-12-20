import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePathData,
  segmentsToPathData,
  flattenSegments,
  segmentsBounds,
  transformSegments,
  segmentsToAnchors,
  anchorsToSegments,
  reverseSegments,
  closeSegments,
  simplifySegments
} from "../js/engine/path.js";
import { ringsToPolygons, polygonsToPathData, ringArea, pointInRing } from "../js/engine/geometry.js";

test("parsePathData normalises absolute and relative commands", () => {
  const abs = parsePathData("M10 10 L30 10 L30 30 Z");
  assert.deepEqual(abs.map((s) => s.cmd), ["M", "L", "L", "Z"]);
  const rel = parsePathData("m10 10 l20 0 l0 20 z");
  assert.deepEqual(rel, abs);
});

test("implicit line commands after move and H/V are expanded", () => {
  const segs = parsePathData("M0 0 10 0 10 10 H20 V30");
  assert.deepEqual(segs.map((s) => [s.cmd, s.x, s.y]), [
    ["M", 0, 0],
    ["L", 10, 0],
    ["L", 10, 10],
    ["L", 20, 10],
    ["L", 20, 30]
  ]);
});

test("smooth cubic reflection (S) mirrors the previous control point", () => {
  const segs = parsePathData("M0 0 C0 10 10 10 10 0 S20 -10 20 0");
  const second = segs[2];
  assert.equal(second.cmd, "C");
  assert.equal(second.x1, 10);
  assert.equal(second.y1, -10);
  assert.equal(second.x, 20);
  assert.equal(second.y, 0);
});

test("quadratic curves convert to cubic and arcs to cubics", () => {
  const quad = parsePathData("M0 0 Q10 10 20 0");
  assert.equal(quad[1].cmd, "C");
  assert.ok(Math.abs(quad[1].x1 - 6.6667) < 0.01);
  const arc = parsePathData("M0 10 A10 10 0 0 1 10 0");
  assert.equal(arc.length, 2);
  const bounds = segmentsBounds(arc);
  assert.ok(bounds.width > 9.8 && bounds.width <= 10.05);
  assert.ok(bounds.height > 9.8 && bounds.height <= 10.05);
});

test("segmentsToPathData round-trips through parsePathData", () => {
  const source = "M2 3 L20 3 C24 3 28 7 28 11 Z";
  const again = segmentsToPathData(parsePathData(source));
  const parsed = parsePathData(again);
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[3], { cmd: "Z" });
  assert.ok(Math.abs(parsed[1].x - 20) < 0.01);
});

test("flattenSegments samples curves and keeps closed flag", () => {
  const subpaths = flattenSegments(parsePathData("M0 0 C0 10 10 10 10 0 Z"), { steps: 8 });
  assert.equal(subpaths.length, 1);
  assert.equal(subpaths[0].closed, true);
  assert.equal(subpaths[0].points.length, 9);
  assert.ok(subpaths[0].points.some(([, y]) => y > 5));
});

test("transformSegments applies translation and scale", () => {
  const out = transformSegments(parsePathData("M1 1 L2 2"), { a: 2, b: 0, c: 0, d: 3, e: 10, f: -5 });
  assert.deepEqual([out[0].x, out[0].y], [12, -2]);
  assert.deepEqual([out[1].x, out[1].y], [14, 1]);
});

test("anchor conversion round-trips open and closed Bezier paths", () => {
  for (const source of [
    "M0 0 L10 0 L10 10",
    "M0 0 C5 0 10 5 10 10 Z",
    "M0 0 C0 5 5 5 5 0 C5 -5 10 -5 10 0 Z"
  ]) {
    const anchors = segmentsToAnchors(parsePathData(source));
    const rebuilt = anchorsToSegments(anchors);
    const a = segmentsBounds(parsePathData(source));
    const b = segmentsBounds(rebuilt);
    assert.ok(Math.abs(a.width - b.width) < 0.01, source);
    assert.ok(Math.abs(a.height - b.height) < 0.01, source);
  }
});

test("reverseSegments keeps closed structure and bounds", () => {
  const original = parsePathData("M0 0 C0 10 10 10 10 0 Z");
  const reversed = reverseSegments(original);
  assert.equal(reversed[0].cmd, "M");
  assert.equal(reversed[reversed.length - 1].cmd, "Z");
  const bounds = segmentsBounds(reversed);
  assert.ok(Math.abs(bounds.width - 10) < 0.01);
});

test("closeSegments appends Z only for open subpaths", () => {
  const closed = closeSegments(parsePathData("M0 0 L10 0 L10 10"));
  assert.equal(closed[closed.length - 1].cmd, "Z");
  const already = closeSegments(parsePathData("M0 0 L10 0 L10 10 Z"));
  assert.equal(already.filter((s) => s.cmd === "Z").length, 1);
});

test("simplifySegments reduces collinear points", () => {
  const segments = parsePathData("M0 0 L5 0 L10 0 L15 0 L20 0");
  const simplified = simplifySegments(segments, 0.5);
  assert.equal(simplified.filter((s) => s.cmd === "L").length, 1);
});

test("ringsToPolygons nests holes by containment", () => {
  const outer = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const hole = [[25, 25], [75, 25], [75, 75], [25, 75]];
  const polygons = ringsToPolygons([outer, hole]);
  assert.equal(polygons.length, 1);
  assert.equal(polygons[0].length, 2);
  assert.ok(Math.abs(ringArea(outer)) === 10000);
  assert.equal(pointInRing([50, 50], outer), true);
  assert.equal(pointInRing([150, 50], outer), false);
  const d = polygonsToPathData(polygons);
  assert.equal((d.match(/M/g) || []).length, 2);
  assert.equal((d.match(/Z/g) || []).length, 2);
});
