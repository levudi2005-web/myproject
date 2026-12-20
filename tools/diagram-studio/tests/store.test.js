import test from "node:test";
import assert from "node:assert/strict";
import { DiagramStore, parseSelKey, selKey } from "../js/store.js";
import { createModel } from "../js/model.js";

function withChain() {
  const store = new DiagramStore();
  const a = store.addNodeAt("rect", 0, 0, "A");
  const b = store.addNodeAt("diamond", 200, 0, "B");
  const edge = store.connect(a.id, b.id);
  return { store, a, b, edge };
}

test("selection helpers encode and decode keys", () => {
  assert.equal(selKey("node", "n_1"), "node:n_1");
  assert.deepEqual(parseSelKey("edge:e:weird"), { kind: "edge", id: "e:weird" });
});

test("addNodeAt commits history, selects the new node and emits events", () => {
  const store = new DiagramStore();
  const events = [];
  store.on("model", () => events.push("model"));
  store.on("selection", () => events.push("selection"));
  const node = store.addNodeAt("process", 40, 60, "Xử lý");
  assert.equal(node.type, "process");
  assert.deepEqual([...store.selection], [`node:${node.id}`]);
  assert.equal(store.history.canUndo(), true);
  assert.equal(events.includes("model"), true);
  assert.equal(events.includes("selection"), true);
  assert.equal(store.history.currentLabelKey(), "history.add");
});

test("connect creates an edge, selects it and ignores invalid endpoints", () => {
  const store = new DiagramStore();
  const a = store.addNodeAt("rect", 0, 0);
  const b = store.addNodeAt("rect", 200, 0);
  const edge = store.connect(a.id, b.id, { label: "yes" });
  assert.equal(edge.label, "yes");
  assert.deepEqual([...store.selection], [`edge:${edge.id}`]);
  assert.equal(store.connect(a.id, "missing"), null);
  assert.equal(store.model.edges.length, 1);
});

test("deleteSelection removes nodes with connected edges and prunes stale selections", () => {
  const { store, b, edge } = withChain();
  store.setSelection([`node:${b.id}`, `edge:${edge.id}`, "node:ghost"]);
  assert.equal(store.deleteSelection(), true);
  assert.equal(store.model.nodes.length, 1);
  assert.equal(store.model.edges.length, 0);
  assert.equal(store.selection.size, 0);
  assert.equal(store.deleteSelection(), false);
});

test("duplicateSelection clones selected elements and selects the copies", () => {
  const { store, a, b, edge } = withChain();
  store.setSelection([`node:${a.id}`, `node:${b.id}`, `edge:${edge.id}`]);
  assert.equal(store.duplicateSelection(), true);
  assert.equal(store.model.nodes.length, 4);
  assert.equal(store.model.edges.length, 2);
  assert.equal(store.selection.size, 3);
  assert.equal([...store.selection].some((key) => key === `node:${a.id}`), false);
});

test("copySelection and pasteClipboard preserve internal edges and offset nodes", () => {
  const { store, a, b, edge } = withChain();
  store.setSelection([`node:${a.id}`, `node:${b.id}`, `edge:${edge.id}`]);
  assert.equal(store.copySelection(), true);
  store.setSelection([]);
  assert.equal(store.pasteClipboard(10), true);
  assert.equal(store.model.nodes.length, 4);
  assert.equal(store.model.edges.length, 2);
  const pastedNodes = store.selectedElements().nodes;
  assert.equal(pastedNodes.length, 2);
  assert.equal(pastedNodes[0].x, a.x + 10);
  assert.equal(pastedNodes[1].y, b.y + 10);
  const pastedEdge = store.model.edges[1];
  assert.equal(pastedEdge.from, pastedNodes[0].id);
  assert.equal(pastedEdge.to, pastedNodes[1].id);
  assert.equal(store.history.currentLabelKey(), "history.paste");

  // Copying only edges copies nothing.
  store.setSelection([`edge:${edge.id}`]);
  assert.equal(store.copySelection(), false);
});
test("updateNode and updateSelection clamp patches and ignore unknown keys", () => {
  const { store, a, edge } = withChain();
  store.setSelection([`node:${a.id}`]);
  store.updateNode(a.id, { fill: "red", w: 5, locked: true, bogus: "x" });
  const node = store.model.nodes[0];
  assert.equal(node.fill.startsWith("#"), true);
  assert.equal(node.w, 24);
  assert.equal(node.locked, true);
  assert.equal(node.bogus, undefined);

  store.setSelection([`node:${a.id}`, `edge:${edge.id}`]);
  store.updateSelection({ routing: "curved", style: "wobbly", width: 100, label: "hi", fill: "#112233" });
  const updatedNode = store.model.nodes[0];
  const updatedEdge = store.model.edges[0];
  assert.equal(updatedNode.fill, "#112233");
  assert.equal(updatedNode.label, "hi");
  assert.equal(updatedEdge.routing, "curved");
  assert.equal(updatedEdge.style, "solid");
  assert.equal(updatedEdge.width, 12);
  assert.equal(updatedEdge.label, "hi");

  store.updateSelection({ label: "nodes only" }, { target: "node" });
  assert.equal(store.model.nodes[0].label, "nodes only");
  assert.equal(store.model.edges[0].label, "hi");
});

test("undo/redo restore model snapshots and prune selection", () => {
  const { store, a, b } = withChain();
  store.setSelection([`node:${b.id}`]);
  store.deleteSelection();
  assert.equal(store.model.nodes.length, 1);
  assert.equal(store.undo(), true);
  assert.equal(store.model.nodes.length, 2);
  assert.equal(store.model.edges.length, 1);
  assert.equal(store.redo(), true);
  assert.equal(store.model.nodes.length, 1);
  assert.equal(store.model.edges.length, 0);
  // Selection pointed at the deleted node and stays pruned after redo.
  assert.equal([...store.selection].some((key) => key.startsWith("node:") && key !== `node:${a.id}`), false);
  store.undo();
  store.addNodeAt("circle", 10, 10);
  // A new action after undo drops the redo branch.
  assert.equal(store.history.canRedo(), false);
  assert.equal(store.model.nodes.length, 3);
});

test("history merges rapid settings/meta updates into one entry", () => {
  const store = new DiagramStore();
  const start = store.history.entries.length;
  store.updateSettings({ grid: false });
  store.updateSettings({ snap: 16 });
  store.updateMeta({ name: "Renamed" });
  store.updateMeta({ category: "flowchart" });
  assert.equal(store.history.entries.length, start + 2);
  assert.equal(store.model.settings.grid, false);
  assert.equal(store.model.settings.snap, 16);
  assert.equal(store.model.meta.name, "Renamed");
  assert.equal(store.model.meta.category, "flowchart");
  assert.equal(store.undo(), true);
  assert.equal(store.model.meta.name, "");
});

test("loadModel, importModel, applyTemplate and runAutoLayout integrate with history", () => {
  const store = new DiagramStore();
  store.importModel(createModel({ nodes: [{ id: "x", type: "rect", x: 0, y: 0, w: 100, h: 60, label: "X" }], edges: [] }));
  assert.equal(store.model.nodes.length, 1);
  assert.equal(store.history.currentLabelKey(), "history.import");

  assert.equal(store.applyTemplate("missing", "vi"), false);
  assert.equal(store.applyTemplate("flowchart", "en"), true);
  assert.equal(store.model.nodes.length > 0, true);
  assert.equal(store.model.edges.length > 0, true);
  assert.equal(store.history.currentLabelKey(), "history.template");

  const result = store.runAutoLayout("LR");
  assert.equal(result.engine === "dagre" || result.engine === "simple", true);
  assert.equal(store.model.settings.layoutDirection, "LR");
  assert.equal(store.history.currentLabelKey(), "history.layout");
  assert.equal(store.undo(), true);
  assert.equal(store.redo(), true);
});

test("selectAll and toggleSelection manage both kinds", () => {
  const { store } = withChain();
  store.selectAll();
  assert.equal(store.selection.size, 3);
  const first = [...store.selection][0];
  store.toggleSelection(first);
  assert.equal(store.selection.size, 2);
  store.toggleSelection(first);
  assert.equal(store.selection.size, 3);
  store.clearSelection();
  assert.equal(store.selection.size, 0);
});

