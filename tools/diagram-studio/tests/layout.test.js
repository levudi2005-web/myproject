import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { LAYOUT_DIRECTIONS, autoLayout, computeRanks } from "../js/layout.js";
import { addEdge, addNode, createModel } from "../js/model.js";

function loadDagre() {
  const source = readFileSync(new URL("../../_shared/vendor/dagre/dagre.min.js", import.meta.url), "utf8");
  const ctx = { console };
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(source, ctx, { filename: "dagre.min.js" });
  return ctx.dagre;
}

const dagre = loadDagre();

function chain() {
  const model = createModel();
  addNode(model, { id: "a", label: "A" });
  addNode(model, { id: "b", label: "B" });
  addNode(model, { id: "c", label: "C" });
  addEdge(model, "a", "b");
  addEdge(model, "b", "c");
  return model;
}

test("computeRanks orders DAG nodes by longest path and tolerates cycles", () => {
  const model = chain();
  addEdge(model, "c", "a");
  addNode(model, { id: "d" });
  const { rank } = computeRanks(model);
  assert.equal(rank.get("a"), 0);
  assert.equal(rank.get("b"), 1);
  assert.equal(rank.get("c"), 2);
  assert.equal(rank.get("d"), 0);
});

test("autoLayout with the built-in engine handles empty models and all directions", () => {
  const empty = createModel();
  assert.deepEqual(autoLayout(empty, { dagreLib: null }), { engine: "none", moved: 0 });
  assert.equal(empty.settings.layoutDirection !== undefined, true);

  for (const direction of LAYOUT_DIRECTIONS) {
    const model = chain();
    const result = autoLayout(model, { direction, dagreLib: null, engine: "simple" });
    assert.equal(result.engine, "simple");
    assert.equal(result.moved, 3);
    assert.equal(model.settings.layoutDirection, direction);
    const xs = model.nodes.map((node) => node.x);
    const ys = model.nodes.map((node) => node.y);
    assert.equal(Math.min(...xs), 40, `${direction} normalized to margin 40 (x)`);
    assert.equal(Math.min(...ys), 40, `${direction} normalized to margin 40 (y)`);
    for (const node of model.nodes) {
      assert.equal(Number.isFinite(node.x) && Number.isFinite(node.y), true);
    }
    const [a, b, c] = model.nodes;
    if (direction === "TB") {
      assert.equal(b.y > a.y && c.y > b.y, true);
      assert.equal(a.x, b.x);
    } else if (direction === "BT") {
      assert.equal(b.y < a.y && c.y < b.y, true);
    } else if (direction === "LR") {
      assert.equal(b.x > a.x && c.x > b.x, true);
      assert.equal(a.y, b.y);
    } else {
      assert.equal(b.x < a.x && c.x < b.x, true);
    }
  }
});

test("built-in layout spreads sibling branches without overlap", () => {
  const model = createModel();
  addNode(model, { id: "root" });
  addNode(model, { id: "left" });
  addNode(model, { id: "right" });
  addNode(model, { id: "end" });
  addEdge(model, "root", "left");
  addEdge(model, "root", "right");
  addEdge(model, "left", "end");
  addEdge(model, "right", "end");
  autoLayout(model, { direction: "TB", dagreLib: null, engine: "simple" });
  const byId = Object.fromEntries(model.nodes.map((node) => [node.id, node]));
  assert.equal(byId.left.y, byId.right.y);
  assert.notEqual(byId.left.x, byId.right.x);
  assert.equal(Math.abs(byId.left.x - byId.right.x) >= byId.left.w + 20, true);
  assert.equal(byId.end.y > byId.left.y, true);
});

test("autoLayout uses dagre when the library is available", () => {
  const model = chain();
  const result = autoLayout(model, { direction: "LR", dagreLib: dagre, engine: "auto" });
  assert.equal(result.engine, "dagre");
  assert.equal(result.moved, 3);
  assert.equal(model.settings.layoutDirection, "LR");
  const [a, b, c] = model.nodes;
  assert.equal(b.x > a.x && c.x > b.x, true);
  assert.equal(Math.min(...model.nodes.map((n) => n.x)), 40);
});

test("autoLayout falls back to the built-in engine when dagre throws", () => {
  const model = chain();
  const broken = { graphlib: { Graph: class { setGraph() {} setDefaultEdgeLabel() {} setNode() {} setEdge() {} } }, layout() { throw new Error("boom"); } };
  const result = autoLayout(model, { dagreLib: broken, direction: "TB", engine: "auto" });
  assert.equal(result.engine, "simple");
  assert.equal(model.nodes[1].y > model.nodes[0].y, true);
});
