import test from "node:test";
import assert from "node:assert/strict";
import { edgeGeometry, nearestSide, normalizeWaypoints } from "../js/geometry.js";
import { createModel, addNode, addEdge, sanitizeImportedModel } from "../js/model.js";
import { DiagramStore } from "../js/store.js";

const node = (overrides = {}) => ({ id: "n", type: "rect", x: 0, y: 0, w: 120, h: 60, ...overrides });

test("straight connectors can anchor to explicit sides", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 300, y: 40 });
  const geo = edgeGeometry({ routing: "straight", fromSide: "bottom", toSide: "top" }, a, b);
  assert.equal(geo.start.side, "bottom");
  assert.equal(geo.end.side, "top");
  assert.equal(geo.start.x, 60);
  assert.equal(geo.end.x, 360);
  assert.equal(geo.points.length, 2);
});

test("waypoints are preserved and rendered as polyline points", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 300, y: 0 });
  const geo = edgeGeometry({ routing: "straight", waypoints: [{ x: 180, y: 120 }] }, a, b);
  assert.equal(geo.points.length, 3);
  assert.deepEqual(geo.points[1], { x: 180, y: 120 });
  assert.match(geo.d, /M .+ L 180 120 L .+/);
});

test("orthogonal route with waypoints stays axis-aligned", () => {
  const a = node({ id: "a" });
  const b = node({ id: "b", x: 320, y: 120 });
  const geo = edgeGeometry({ routing: "orthogonal", waypoints: [{ x: 200, y: 150 }] }, a, b);
  assert.ok(geo.points.length >= 4);
  for (let index = 0; index < geo.points.length - 1; index += 1) {
    const p1 = geo.points[index];
    const p2 = geo.points[index + 1];
    const aligned = Math.abs(p1.x - p2.x) < 0.01 || Math.abs(p1.y - p2.y) < 0.01;
    assert.equal(aligned, true, `segment ${index} must be horizontal or vertical`);
  }
});

test("nearestSide picks the closest anchor and normalizeWaypoints filters bad input", () => {
  const box = node();
  assert.equal(nearestSide(box, { x: -20, y: 30 }), "left");
  assert.equal(nearestSide(box, { x: 140, y: 30 }), "right");
  assert.equal(nearestSide(box, { x: 60, y: -20 }), "top");
  assert.deepEqual(normalizeWaypoints([{ x: 1, y: 2 }, { x: "bad" }, null, { x: 3, y: 4 }]), [
    { x: 1, y: 2 },
    { x: 3, y: 4 }
  ]);
});

test("model and store round-trip edge waypoints and side anchors", () => {
  const model = createModel();
  addNode(model, { id: "a" });
  addNode(model, { id: "b", x: 300 });
  const edge = addEdge(model, "a", "b", { fromSide: "bottom", toSide: "top", waypoints: [{ x: 40, y: 100 }] });
  assert.equal(edge.fromSide, "bottom");
  assert.equal(edge.toSide, "top");
  assert.deepEqual(edge.waypoints, [{ x: 40, y: 100 }]);

  const imported = sanitizeImportedModel(JSON.parse(JSON.stringify(model)));
  assert.deepEqual(imported.edges[0].waypoints, [{ x: 40, y: 100 }]);
  assert.equal(imported.edges[0].fromSide, "bottom");

  const store = new DiagramStore();
  store.loadModel(model);
  store.updateEdge(edge.id, { waypoints: [{ x: 80, y: 120 }] }, { mergeKey: "route" });
  assert.deepEqual(store.model.edges[0].waypoints, [{ x: 80, y: 120 }]);
  store.updateEdge(edge.id, { waypoints: [] });
  assert.deepEqual(store.model.edges[0].waypoints, []);
});
