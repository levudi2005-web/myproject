import test from "node:test";
import assert from "node:assert/strict";
import { createColumn, createModel, createTable } from "../js/model.js";
import { validateModel, validateForDialect, summarizeIssues } from "../js/validator.js";

test("validator reports structural problems", () => {
  const noPk = createTable({ id: "t1", name: "select", columns: [createColumn({ id: "c1", name: "user", type: "VARCHAR" })] });
  const empty = createTable({ id: "t2", name: "empty_table", columns: [] });
  const duplicateA = createTable({ id: "t3", name: "dup", columns: [createColumn({ id: "c3", name: "id", primaryKey: true })] });
  const duplicateB = createTable({ id: "t4", name: "dup", columns: [createColumn({ id: "c4", name: "id", primaryKey: true })] });
  const parent = createTable({
    id: "t5",
    name: "parent",
    columns: [createColumn({ id: "c5", name: "id", type: "INT", primaryKey: true })]
  });
  const child = createTable({
    id: "t6",
    name: "child",
    columns: [
      createColumn({ id: "c6", name: "id", type: "INT", primaryKey: true }),
      createColumn({ id: "c7", name: "parent_id", type: "VARCHAR" })
    ]
  });
  const model = createModel({ tables: [noPk, empty, duplicateA, duplicateB, parent, child] });
  model.relations.push({
    id: "r1",
    fromTable: "t6",
    fromColumns: ["c7"],
    toTable: "t5",
    toColumns: ["c5"],
    relationType: "many-to-one",
    cardinality: "1:N",
    nullable: true,
    onDelete: "",
    onUpdate: "",
    constraintName: "fk_child_parent"
  });
  const issues = validateModel(model);
  const codes = new Set(issues.map((issue) => issue.code));
  for (const code of [
    "table_without_pk",
    "reserved_keyword",
    "empty_table",
    "duplicate_table_name",
    "fk_type_mismatch",
    "orphan_table"
  ]) {
    assert.ok(codes.has(code), `expected issue code ${code}`);
  }
  const summary = summarizeIssues(issues);
  assert.ok(summary.error >= 1);
  assert.ok(summary.warning >= 1);
  const mismatch = issues.find((issue) => issue.code === "fk_type_mismatch");
  assert.equal(mismatch.target.relationId, "r1");
});

test("validator reports export compatibility warnings per dialect", () => {
  const table = createTable({
    name: "flags",
    columns: [
      createColumn({ name: "id", type: "INT", primaryKey: true, autoIncrement: true }),
      createColumn({ name: "enabled", type: "BOOLEAN", defaultValue: "TRUE" }),
      createColumn({ name: "payload", type: "UUID" }),
      createColumn({ name: "huge", type: "VARCHAR", length: 5000 })
    ]
  });
  const model = createModel({ tables: [table] });
  const oracleIssues = validateForDialect(model, "oracle");
  const oracleCodes = new Set(oracleIssues.map((issue) => issue.code));
  assert.ok(oracleCodes.has("boolean_to_number"));
  assert.ok(oracleCodes.has("varchar_to_clob"));
  assert.ok(oracleCodes.has("type_mapped"));
  const sqliteIssues = validateForDialect(model, "sqlite");
  const sqliteCodes = new Set(sqliteIssues.map((issue) => issue.code));
  assert.ok(sqliteCodes.has("boolean_to_integer"));
  const postgresIssues = validateForDialect(model, "postgres");
  assert.equal(postgresIssues.some((issue) => issue.code === "boolean_to_number"), false);
});
