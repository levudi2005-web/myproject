import test from "node:test";
import assert from "node:assert/strict";
import { AppStore } from "../js/store.js";
import * as commands from "../js/commands.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

globalThis.window = globalThis.window || {
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (callback) => setTimeout(callback, 0)
};

function newStore() {
  const store = new AppStore();
  store.project = { id: "p_test", name: "Test", dialect: "postgres" };
  store.model.meta.name = "Test";
  store.history.reset(store.model);
  return store;
}

test("canvas edits regenerate SQL when SQL is clean", () => {
  const store = newStore();
  const { result } = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "customers" }));
  assert.equal(store.model.tables.length, 1);
  assert.equal(store.sqlDirty, false);
  assert.match(store.sql, /CREATE TABLE "customers"/);
  assert.equal(store.issues.some((issue) => issue.code === "orphan_table"), true);
  store.commit("history.addColumn", (draft) =>
    commands.addColumn(draft, { tableId: result.tableId, column: { name: "email", type: "VARCHAR", length: 120, unique: true } })
  );
  assert.match(store.sql, /"email" VARCHAR\(120\) UNIQUE/);
});

test("manual SQL edits are preserved while dirty and overwritten only on regeneration", () => {
  const store = newStore();
  store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "a" }));
  store.setSqlText("-- custom sql\nSELECT 1;");
  assert.equal(store.sqlDirty, true);
  store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "b" }));
  assert.equal(store.sql, "-- custom sql\nSELECT 1;", "dirty SQL is not overwritten by canvas edits");
  assert.equal(store.sqlDirty, true);
  const generated = store.regenerateSqlFromModel();
  assert.equal(store.sqlDirty, false);
  assert.match(store.sql, /CREATE TABLE "b"/);
  assert.equal(generated.sql, store.sql);
});

test("undo and redo restore the model and resynchronize SQL", () => {
  const store = newStore();
  store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "one" }));
  store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "two" }));
  assert.equal(store.model.tables.length, 2);
  const undo = store.undo();
  assert.equal(undo.model.tables.length, 1);
  assert.equal(store.model.tables.length, 1);
  assert.doesNotMatch(store.sql, /CREATE TABLE "two"/);
  const redo = store.redo();
  assert.equal(redo.model.tables.length, 2);
  assert.match(store.sql, /CREATE TABLE "two"/);
});

test("SQL import applies to the model and keeps SQL text; broken script keeps previous model", async () => {
  const store = newStore();
  const sql = 'CREATE TABLE "users" ("id" INT PRIMARY KEY, "email" VARCHAR(100) UNIQUE);';
  const result = await store.applySqlText({ sqlText: sql, nspParse, dbmlParse });
  assert.equal(result.ok, true);
  assert.equal(store.model.tables.length, 1);
  assert.equal(store.sql, sql, "SQL text is kept as typed");
  assert.equal(store.sqlDirty, false);
  assert.equal(store.parseStats.parsed, 1);

  const broken = await store.applySqlText({ sqlText: "CREATE TABLE broken (id INT", nspParse, dbmlParse });
  assert.equal(broken.keptModel, true);
  assert.equal(store.model.tables.length, 1, "previous model survives fully broken SQL");
  assert.ok(store.diagnostics.some((item) => item.severity === "error"));
  assert.equal(store.sqlDirty, true, "broken SQL is marked unsynced");
  assert.equal(store.sql, "CREATE TABLE broken (id INT");

  const partial = await store.applySqlText({
    sqlText: 'CREATE TABLE "ok" ("id" INT PRIMARY KEY);\nCREATE TABLE broken (id INT;',
    nspParse,
    dbmlParse
  });
  assert.equal(partial.ok, true);
  assert.equal(store.model.tables.length, 1);
  assert.equal(store.model.tables[0].name, "ok");
  assert.equal(partial.stats.failed, 1);
});

test("dialect change regenerates SQL when clean and keeps dirty SQL otherwise", () => {
  const store = newStore();
  store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "users" }));
  store.setDialect("mysql");
  assert.equal(store.model.dialect, "mysql");
  assert.match(store.sql, /`users`/);
  assert.equal(store.sqlDirty, false);
  store.setSqlText("SELECT 1;");
  store.setDialect("oracle");
  assert.equal(store.model.dialect, "oracle");
  assert.equal(store.sql, "SELECT 1;", "dirty SQL kept on dialect change");
  assert.equal(store.sqlDirty, true);
});

test("selection is sanitized when the selected object is deleted", () => {
  const store = newStore();
  const created = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "users" })).result;
  store.selectColumn(created.tableId, store.model.tables[0].columns[0].id);
  assert.equal(store.getSelectedColumnRefs().length, 1);
  store.commit("history.deleteTable", (draft) => commands.deleteTable(draft, { tableId: created.tableId }));
  assert.equal(store.selection.tableIds.length, 0);
  assert.equal(store.selection.columns.length, 0);
});

test("association diamond positions join drag transactions and survive undo/redo", () => {
  const store = newStore();
  const users = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "users" })).result;
  const orders = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "orders" })).result;
  const relation = store.commit(
    "history.addRelation",
    (draft) =>
      commands.addRelation(draft, {
        fromTableId: orders.tableId,
        toTableId: users.tableId,
        createColumns: true
      })
  ).result;
  const assocId = `assoc_r_${relation.relationId}`;
  const beforeOrdersX = store.model.positions[orders.tableId].x;
  store.beginDrag();
  store.updateDragPositions({
    [orders.tableId]: { x: 260, y: 180 },
    [assocId]: { x: 140, y: 96 }
  });
  assert.equal(store.endDrag(), true);
  assert.deepEqual(store.model.positions[orders.tableId], { x: 260, y: 180 });
  assert.deepEqual(store.model.associationPositions[assocId], { x: 140, y: 96 });
  assert.deepEqual(store.getPositions()[assocId], { x: 140, y: 96 });
  store.undo();
  assert.equal(store.model.relationshipPositions?.[assocId], undefined);
  assert.equal(store.model.associationPositions[assocId], undefined);
  assert.equal(store.model.positions[orders.tableId].x, beforeOrdersX);
  store.redo();
  assert.deepEqual(store.model.associationPositions[assocId], { x: 140, y: 96 });
  assert.deepEqual(store.model.positions[orders.tableId], { x: 260, y: 180 });
});

test("setPositions routes association ids and ignores unknown ids", () => {
  const store = newStore();
  const created = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "users" })).result;
  store.commit("history.setPositions", (draft) =>
    commands.setPositions(draft, {
      positions: {
        [created.tableId]: { x: 10, y: 20 },
        "assoc_t_t_missing": { x: 30, y: 40 },
        "ghost_id": { x: 50, y: 60 }
      }
    })
  );
  assert.deepEqual(store.model.positions[created.tableId], { x: 10, y: 20 });
  assert.equal(store.model.positions.ghost_id, undefined);
});

test("drag transactions coalesce positions into one undoable history entry", () => {
  const store = newStore();
  const created = store.commit("history.addTable", (draft) => commands.addTable(draft, { name: "users" })).result;
  const beforeX = store.model.positions[created.tableId].x;
  store.beginDrag();
  store.updateDragPositions({ [created.tableId]: { x: 300, y: 240 } });
  store.updateDragPositions({ [created.tableId]: { x: 420, y: 260 } });
  assert.equal(store.endDrag(), true);
  assert.equal(store.model.positions[created.tableId].x, 420);
  assert.equal(store.history.entries[store.history.index].mergeKey, "move");
  const undo = store.undo();
  assert.equal(undo.model.positions[created.tableId].x, beforeX);
  assert.equal(store.sqlDirty, false);
  assert.ok(store.sql.includes("CREATE TABLE"));
});
