import test from "node:test";
import assert from "node:assert/strict";
import {
  MODEL_FORMAT,
  createColumn,
  createModel,
  createTable,
  isUniqueColumnSet,
  isJunctionTable
} from "../js/model.js";
import * as commands from "../js/commands.js";

test("createModel reconciles flags, names, positions and relations", () => {
  const table = createTable({
    name: "users",
    columns: [
      createColumn({ name: "id", type: "INT", primaryKey: true }),
      createColumn({ name: "name", type: "varchar" }),
      createColumn({ name: "name", type: "VARCHAR" })
    ]
  });
  const model = createModel({ tables: [table] });
  assert.equal(model.format, MODEL_FORMAT);
  assert.equal(model.tables[0].columns[0].nullable, false);
  assert.equal(model.tables[0].columns[0].notNull, true);
  assert.equal(model.tables[0].columns[1].type, "VARCHAR");
  assert.equal(model.tables[0].columns[2].name, "name_2");
  assert.ok(model.positions[table.id]);
});

test("reconcileModel removes dangling relations and derives 1:1 cardinality for unique FKs", () => {
  const users = createTable({ id: "t_users", name: "users", columns: [createColumn({ id: "c_id", name: "id", primaryKey: true })] });
  const profiles = createTable({
    id: "t_profiles",
    name: "profiles",
    columns: [
      createColumn({ id: "c_pid", name: "id", primaryKey: true }),
      createColumn({ id: "c_uid", name: "user_id", type: "INT", unique: true })
    ]
  });
  const model = createModel({
    tables: [users, profiles],
    relations: [
      { id: "r1", fromTable: "t_profiles", fromColumns: ["c_uid"], toTable: "t_users", toColumns: ["c_id"], relationType: "many-to-one", cardinality: "1:N" },
      { id: "r2", fromTable: "t_profiles", fromColumns: ["c_uid"], toTable: "missing", toColumns: ["c_id"] }
    ]
  });
  assert.equal(model.relations.length, 1);
  assert.equal(model.relations[0].cardinality, "1:1");
  assert.equal(model.relations[0].relationType, "one-to-one");
  assert.equal(isUniqueColumnSet(profiles, ["c_uid"]), true);
});

test("junction table detection (composite PK made of FK columns)", () => {
  const users = createTable({ id: "t_u", name: "users", columns: [createColumn({ id: "u_id", name: "id", primaryKey: true })] });
  const roles = createTable({ id: "t_r", name: "roles", columns: [createColumn({ id: "r_id", name: "id", primaryKey: true })] });
  const userRoles = createTable({
    id: "t_ur",
    name: "user_roles",
    columns: [
      createColumn({ id: "ur_u", name: "user_id", primaryKey: true }),
      createColumn({ id: "ur_r", name: "role_id", primaryKey: true })
    ]
  });
  const model = createModel({
    tables: [users, roles, userRoles],
    relations: [
      { fromTable: "t_ur", fromColumns: ["ur_u"], toTable: "t_u", toColumns: ["u_id"] },
      { fromTable: "t_ur", fromColumns: ["ur_r"], toTable: "t_r", toColumns: ["r_id"] }
    ]
  });
  assert.equal(isJunctionTable(model, model.tables[2]), true);
  assert.equal(isJunctionTable(model, model.tables[0]), false);
});

test("commands add/duplicate/delete tables and columns through drafts", () => {
  const model = createModel();
  const created = commands.addTable(model, { name: "customers" });
  assert.equal(model.tables.length, 1);
  assert.equal(model.tables[0].columns[0].name, "id");
  const added = commands.addColumn(model, { tableId: created.tableId, column: { name: "email", type: "VARCHAR", length: 100 } });
  assert.equal(model.tables[0].columns.length, 2);
  commands.updateColumn(model, { tableId: created.tableId, columnId: added.columnId, changes: { unique: true, primaryKey: true, nullable: true } });
  const column = model.tables[0].columns[1];
  assert.equal(column.unique, true);
  assert.equal(column.nullable, false);
  const copy = commands.duplicateTable(model, { tableId: created.tableId });
  assert.equal(model.tables.length, 2);
  assert.equal(model.tables[1].name, "customers_copy");
  assert.notEqual(model.tables[1].columns[0].id, model.tables[0].columns[0].id);
  commands.deleteColumn(model, { tableId: created.tableId, columnId: model.tables[0].columns[0].id });
  assert.equal(model.tables[0].columns.some((item) => item.name === "id"), false);
  commands.deleteTable(model, { tableId: copy.tableId });
  assert.equal(model.tables.length, 1);
});

test("addRelation creates FK columns and validates inputs", () => {
  const model = createModel();
  const tenants = commands.addTable(model, { name: "tenants", columns: [createColumn({ name: "tenant_id", primaryKey: true })] });
  const orders = commands.addTable(model, { name: "orders" });
  const relation = commands.addRelation(model, {
    fromTableId: orders.tableId,
    toTableId: tenants.tableId,
    toColumns: [model.tables.find((table) => table.id === tenants.tableId).columns[0].id],
    createColumns: true
  });
  assert.equal(model.relations.length, 1);
  assert.equal(relation.createdColumns.length, 1);
  assert.equal(model.tables.find((table) => table.id === orders.tableId).columns.length, 2);
  const emptyTarget = commands.addTable(model, { name: "empty_target", columns: [createColumn({ name: "label", type: "VARCHAR" })] });
  assert.throws(
    () => commands.addRelation(model, { fromTableId: orders.tableId, toTableId: emptyTarget.tableId, createColumns: true }),
    /target_has_no_primary_key/
  );
  assert.throws(
    () => commands.addRelation(model, { fromTableId: "missing", toTableId: tenants.tableId }),
    /unknown_table/
  );
});
