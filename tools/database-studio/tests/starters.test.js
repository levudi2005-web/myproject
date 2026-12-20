import test from "node:test";
import assert from "node:assert/strict";
import { STARTER_SCHEMAS, findStarterSchema } from "../js/starter-schemas.js";
import { parseSql } from "../js/parser/index.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

test("starter schema library exposes complete, bilingual catalog entries", () => {
  assert.equal(STARTER_SCHEMAS.length >= 5, true);
  const ids = new Set();
  for (const schema of STARTER_SCHEMAS) {
    assert.equal(ids.has(schema.id), false, schema.id);
    ids.add(schema.id);
    assert.equal(typeof schema.sql, "string");
    assert.equal(schema.sql.trim().length > 100, true, schema.id);
    assert.match(schema.nameKey, /^starter\./);
    assert.match(schema.descKey, /^starterDesc\./);
  }
  assert.equal(findStarterSchema("missing"), null);
});

test("every starter schema parses into tables, keys and relations without errors", async () => {
  for (const starter of STARTER_SCHEMAS) {
    const result = await parseSql(starter.sql, {
      dialect: starter.dialect,
      existingModel: null,
      useLibraries: true,
      nspParse,
      dbmlParse
    });
    const errors = (result.diagnostics || []).filter((item) => item.severity === "error");
    assert.equal(errors.length, 0, `${starter.id}: ${errors.map((item) => item.reason).join("; ")}`);
    assert.equal(result.model.tables.length >= 4, true, `${starter.id} tables`);
    assert.equal(result.model.relations.length >= 3, true, `${starter.id} relations`);
    assert.equal(result.stats.failed, 0, `${starter.id} failed statements`);
    for (const table of result.model.tables) {
      assert.equal(table.columns.length >= 2, true, `${starter.id}/${table.name} columns`);
      assert.equal(table.columns.some((column) => column.primaryKey), true, `${starter.id}/${table.name} has PK`);
    }
  }
});
