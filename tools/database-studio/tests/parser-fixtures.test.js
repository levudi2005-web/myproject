import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql } from "../js/parser/index.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, "fixtures", `${name}.sql`), "utf8");
const EXPECTED = {
  postgres: { tables: 4, columns: 20, relations: 4 },
  mysql: { tables: 4, columns: 20, relations: 4 },
  mariadb: { tables: 4, columns: 19, relations: 4 },
  oracle: { tables: 4, columns: 22, relations: 4 },
  sqlserver: { tables: 4, columns: 18, relations: 4 },
  sqlite: { tables: 4, columns: 18, relations: 4 }
};

for (const dialect of Object.keys(EXPECTED)) {
  test(`${dialect}: library parser and built-in fallback produce the canonical model`, async () => {
    const sql = fixture(dialect);
    for (const useLibraries of [true, false]) {
      const result = await parseSql(sql, { dialect, useLibraries, nspParse, dbmlParse });
      const label = `${dialect} libraries=${useLibraries}`;
      assert.equal(result.stats.failed, 0, `${label}: no failed statements`);
      assert.equal(result.model.tables.length, EXPECTED[dialect].tables, `${label}: tables`);
      assert.equal(result.model.relations.length, EXPECTED[dialect].relations, `${label}: relations`);
      const columns = result.model.tables.reduce((sum, table) => sum + table.columns.length, 0);
      assert.equal(columns, EXPECTED[dialect].columns, `${label}: columns`);
      assert.equal(result.model.dialect, dialect, `${label}: dialect preserved`);
      if (useLibraries && dialect !== "oracle") {
        assert.ok(result.stats.parsers["node-sql-parser"] > 0, `${label}: node-sql-parser used`);
      }
      if (useLibraries && dialect === "oracle") {
        assert.equal(result.stats.parsers["node-sql-parser"], 0, "oracle has no node-sql-parser build");
      }
      const selfRef = result.model.relations.some((relation) => relation.fromTable === relation.toTable);
      assert.equal(selfRef, true, `${label}: self-referencing FK preserved`);
      const composite = result.model.relations.some((relation) => relation.fromColumns.length > 1);
      assert.equal(composite, true, `${label}: composite FK preserved`);
      const identities = result.model.tables.flatMap((table) => table.columns).filter((column) => column.autoIncrement);
      assert.ok(identities.length > 0, `${label}: identity/auto increment preserved`);
    }
  });
}

test("postgres and oracle details: schema, identity, comments and composite PK", async () => {
  const pg = await parseSql(fixture("postgres"), { dialect: "postgres", nspParse, dbmlParse });
  const users = pg.model.tables.find((table) => table.name === "users");
  assert.equal(users.schema, "app");
  assert.equal(users.columns.find((column) => column.name === "id").primaryKey, true);
  assert.equal(users.columns.find((column) => column.name === "id").autoIncrement, true);
  const userRoles = pg.model.tables.find((table) => table.name === "user_roles");
  assert.equal(userRoles.columns.filter((column) => column.primaryKey).length, 3);
  assert.equal(users.columns.find((column) => column.name === "email").note, "Unique login email");

  const oracle = await parseSql(fixture("oracle"), { dialect: "oracle", nspParse, dbmlParse });
  const oracleUsers = oracle.model.tables.find((table) => table.name === "USERS");
  const oracleTenants = oracle.model.tables.find((table) => table.name === "TENANTS");
  assert.equal(oracleUsers.columns.find((column) => column.name === "ID").autoIncrement, true);
  assert.equal(oracleTenants.columns.find((column) => column.name === "CREATED_AT").type, "TIMESTAMPTZ");
  assert.equal(oracleUsers.columns.find((column) => column.name === "EMAIL").note, "Unique login email");
  assert.ok(oracleUsers.columns.some((column) => column.name === "PHONE"), "ALTER TABLE ADD (...) column imported");
});

test("mysql/mariadb details: enum, auto increment, change column and unsupported sequence warning", async () => {
  const mysql = await parseSql(fixture("mysql"), { dialect: "mysql", nspParse, dbmlParse });
  const users = mysql.model.tables.find((table) => table.name === "users");
  const status = users.columns.find((column) => column.name === "status");
  assert.equal(status.type, "ENUM");
  assert.match(status.originalType, /ENUM\('pending'/);
  assert.equal(users.columns.find((column) => column.name === "id").autoIncrement, true);
  const roles = mysql.model.tables.find((table) => table.name === "roles");
  assert.ok(roles.columns.some((column) => column.name === "role_description"), "CHANGE COLUMN rename applied");

  const mariadb = await parseSql(fixture("mariadb"), { dialect: "mariadb", nspParse, dbmlParse });
  assert.ok(
    mariadb.diagnostics.some((item) => item.code === "unsupported_create_object" && item.objectType === "SEQUENCE"),
    "unsupported CREATE SEQUENCE reported"
  );
});
