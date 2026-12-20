import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql } from "../js/parser/index.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, "fixtures", `${name}.sql`), "utf8");

test("sqlserver and sqlite details: identity, brackets, quoted column names", async () => {
  const tsql = await parseSql(fixture("sqlserver"), { dialect: "sqlserver", nspParse, dbmlParse });
  const users = tsql.model.tables.find((table) => table.name === "users");
  assert.equal(users.schema, "dbo");
  assert.equal(users.columns.find((column) => column.name === "id").autoIncrement, true);
  const compositeFk = tsql.model.relations.find((relation) => relation.constraintName === "FK_user_roles_user");
  assert.ok(compositeFk && compositeFk.fromColumns.length === 2, "SQL Server composite FK via ALTER WITH CHECK imported");

  const sqlite = await parseSql(fixture("sqlite"), { dialect: "sqlite", nspParse, dbmlParse });
  const sqliteUsers = sqlite.model.tables.find((table) => table.name === "users");
  assert.ok(sqliteUsers.columns.some((column) => column.name === "display name"), "quoted identifier with space preserved");
  assert.equal(sqliteUsers.columns.find((column) => column.name === "id").autoIncrement, true);
  assert.ok(sqlite.diagnostics.some((item) => item.code === "skipped_non_ddl"), "PRAGMA reported as skipped non-DDL");
});
