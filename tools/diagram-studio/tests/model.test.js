import test from "node:test";
import assert from "node:assert/strict";
import {
  DIAGRAM_FORMAT,
  MAX_EDGES,
  MAX_NODES,
  addEdge,
  addNode,
  createModel,
  duplicateElements,
  getEdge,
  getNode,
  modelBounds,
  nextId,
  removeElements,
  sanitizeImportedModel,
  selectionBounds
} from "../js/model.js";
import { SHAPES } from "../js/shapes.js";

test("createModel sets format, default settings and empty arrays", () => {
  const model = createModel({ meta: { name: "Demo" }, settings: { grid: false } });
  assert.equal(model.format, DIAGRAM_FORMAT);
  assert.equal(model.meta.name, "Demo");
  assert.equal(model.meta.category, "general");
  assert.equal(model.settings.grid, false);
  assert.equal(model.settings.snap, 8);
  assert.equal(model.settings.layoutDirection, "TB");
  assert.deepEqual(model.nodes, []);
  assert.deepEqual(model.edges, []);
});

test("addNode applies shape defaults and falls back to rect for unknown types", () => {
  const model = createModel();
  const rect = addNode(model, { type: "rect", x: 10, y: 20 });
  assert.equal(rect.type, "rect");
  assert.equal(rect.id, "n_1");
  assert.equal(rect.w, SHAPES.rect.w);
  assert.equal(rect.h, SHAPES.rect.h);
  assert.equal(rect.x, 10);
  assert.equal(rect.y, 20);

  const unknown = addNode(model, { type: "does-not-exist" });
  assert.equal(unknown.type, "rect");
  assert.equal(unknown.id, "n_2");
  assert.equal(model.nodes.length, 2);
});

test("nextId skips taken identifiers across nodes and edges", () => {
  const model = createModel();
  addNode(model, { id: "n_3" });
  addNode(model, { id: "n_4" });
  const edge = addEdge(model, "n_3", "n_4");
  assert.equal(edge.id, "e_3");
  // candidate n_3/n_4 are taken, so it increments.
  assert.equal(nextId(model, "n"), "n_5");
});

test("addEdge validates endpoints, deduplicates identical straight edges, allows parallel", () => {
  const model = createModel();
  addNode(model, { id: "a" });
  addNode(model, { id: "b" });
  assert.equal(addEdge(model, "a", "missing"), null);
  assert.equal(model.edges.length, 0);

  const first = addEdge(model, "a", "b", { label: "next" });
  assert.equal(first.from, "a");
  assert.equal(first.to, "b");
  assert.equal(first.label, "next");
  assert.equal(first.arrowEnd, true);
  assert.equal(first.arrowStart, false);

  const duplicate = addEdge(model, "a", "b");
  assert.equal(duplicate, first);
  assert.equal(model.edges.length, 1);

  const parallel = addEdge(model, "a", "b", { allowParallel: true, routing: "curved" });
  assert.notEqual(parallel, first);
  assert.equal(parallel.routing, "curved");
  assert.equal(model.edges.length, 2);

  // Invalid enumerations fall back to safe defaults.
  const fallback = addEdge(model, "b", "a", { routing: "bogus", style: "bogus", color: "not-a-color" });
  assert.equal(fallback.routing, "straight");
  assert.equal(fallback.style, "solid");
  assert.equal(fallback.color.startsWith("#"), true);
});
test("removeElements deletes selected nodes and their connected edges", () => {
  const model = createModel();
  addNode(model, { id: "a" });
  addNode(model, { id: "b" });
  addNode(model, { id: "c" });
  const e1 = addEdge(model, "a", "b");
  addEdge(model, "b", "c");
  const removed = removeElements(model, new Set(["node:b"]));
  assert.deepEqual(removed, { nodes: 1, edges: 2 });
  assert.deepEqual(model.nodes.map((n) => n.id), ["a", "c"]);
  assert.equal(model.edges.length, 0);
  assert.equal(getEdge(model, e1.id), null);
});

test("duplicateElements clones nodes and internal edges with new ids and offset", () => {
  const model = createModel();
  const a = addNode(model, { id: "a", x: 10, y: 10 });
  const b = addNode(model, { id: "b", x: 100, y: 10 });
  const edge = addEdge(model, "a", "b");
  const { created, selection } = duplicateElements(model, new Set(["node:a", "node:b", `edge:${edge.id}`]));
  assert.equal(created.length, 2);
  assert.equal(model.nodes.length, 4);
  assert.equal(model.edges.length, 2);
  assert.equal(selection.size, 3);
  const copyA = model.nodes[2];
  assert.notEqual(copyA.id, a.id);
  assert.equal(copyA.x, a.x + 26);
  assert.equal(copyA.y, a.y + 26);
  const copyEdge = model.edges[1];
  assert.notEqual(copyEdge.id, edge.id);
  assert.equal(copyEdge.from, copyA.id);
  assert.equal(copyEdge.to, model.nodes[3].id);
  assert.equal(getNode(model, b.id).x, 100);
});

test("selectionBounds and modelBounds compute padded boxes", () => {
  const model = createModel();
  const a = addNode(model, { x: 0, y: 0, w: 100, h: 60 });
  const b = addNode(model, { x: 200, y: 100, w: 80, h: 40 });
  const box = selectionBounds(model, new Set([`node:${a.id}`, `node:${b.id}`]));
  assert.deepEqual(box, { x: 0, y: 0, w: 280, h: 140 });
  assert.deepEqual(modelBounds(model, 10), { x: -10, y: -10, w: 300, h: 160 });
  assert.equal(modelBounds(createModel()), null);
});

test("sanitizeImportedModel validates structure and clamps hostile values", () => {
  assert.throws(() => sanitizeImportedModel(null), { code: "invalid_file" });
  assert.throws(() => sanitizeImportedModel({ nodes: [] }), { code: "invalid_file" });
  assert.throws(() => sanitizeImportedModel({ nodes: new Array(MAX_NODES + 1).fill({}), edges: [] }), { code: "too_large" });
  assert.throws(() => sanitizeImportedModel({ nodes: [], edges: new Array(MAX_EDGES + 1).fill({}) }), { code: "too_large" });

  const model = sanitizeImportedModel({
    meta: { name: "x".repeat(300), category: "y".repeat(100) },
    settings: { grid: false, snap: 999, gridSize: -10, layoutDirection: "XX" },
    nodes: [
      null,
      { id: "dup", type: "bogus", label: "L".repeat(500), x: "NaN", y: 1e9, w: 1, h: 99999, fill: "javascript:alert(1)", fontSize: 999 },
      { id: "dup", type: "diamond", x: 50, y: 60 }
    ],
    edges: [
      { id: "e1", from: "n_1", to: "missing" },
      { id: "e1", from: "dup", to: "dup_2", label: "E".repeat(400), width: 99, style: "weird", color: "url(#x)" }
    ]
  });
  assert.equal(model.meta.name.length, 120);
  assert.equal(model.meta.category.length, 32);
  assert.equal(model.settings.grid, false);
  assert.equal(model.settings.snap, 64);
  assert.equal(model.settings.gridSize, 8);
  assert.equal(model.settings.layoutDirection, "TB");
  assert.equal(model.nodes.length, 2);
  const [first, second] = model.nodes;
  assert.equal(first.type, "rect");
  assert.equal(first.label.length, 300);
  assert.equal(first.x, 0);
  assert.equal(first.y, 100000);
  assert.equal(first.w, 24);
  assert.equal(first.h, 2400);
  assert.equal(first.fill.startsWith("#"), true);
  assert.equal(first.fontSize, 48);
  assert.notEqual(first.id, second.id);
  assert.equal(second.type, "diamond");
  assert.equal(second.x, 50);
  // Only the edge whose endpoints exist is kept; clamped label/width/color/style.
  assert.equal(model.edges.length, 1);
  assert.equal(model.edges[0].to, "dup_2");
  assert.equal(model.edges[0].label.length, 160);
  assert.equal(model.edges[0].width, 12);
  assert.equal(model.edges[0].style, "solid");
  assert.equal(model.edges[0].color.startsWith("#"), true);
});

