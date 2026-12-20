import test from "node:test";
import assert from "node:assert/strict";
import { createModel, createTable } from "../js/model.js";
import { HistoryManager } from "../js/history.js";

test("history supports undo, redo and coalesced drag steps", () => {
  const history = new HistoryManager({ limit: 5, mergeWindowMs: 10000 });
  const base = createModel();
  history.reset(base);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);

  const state1 = createModel({ tables: [createTable({ name: "a" })] });
  history.record({ labelKey: "history.addTable", before: base, after: state1 });
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), false);
  const undo1 = history.undo();
  assert.equal(undo1.model.tables.length, 0);
  assert.equal(history.canRedo(), true);
  const redo1 = history.redo();
  assert.equal(redo1.model.tables.length, 1);
  assert.equal(redo1.labelKey, "history.addTable");

  const movedA = createModel({ tables: state1.tables, positions: { [state1.tables[0].id]: { x: 10, y: 10 } } });
  history.record({ labelKey: "history.moveTables", before: state1, after: movedA, mergeKey: "move" });
  const movedB = createModel({ tables: state1.tables, positions: { [state1.tables[0].id]: { x: 99, y: 99 } } });
  history.record({ labelKey: "history.moveTables", before: movedA, after: movedB, mergeKey: "move" });
  const undo2 = history.undo();
  assert.equal(undo2.model.positions[state1.tables[0].id].x, state1.positions[state1.tables[0].id].x);
  assert.equal(history.canUndo(), true);
});

test("history drops the oldest entries beyond its limit", () => {
  const history = new HistoryManager({ limit: 3 });
  let model = createModel();
  history.reset(model);
  for (let index = 0; index < 5; index += 1) {
    const next = createModel({ tables: Array.from({ length: index + 1 }, (_, i) => createTable({ name: `t${i}` })) });
    history.record({ labelKey: "history.addTable", before: model, after: next });
    model = next;
  }
  assert.equal(history.entries.length, 3);
  assert.equal(history.canUndo(), true);
});
