import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql, detectDialect, getCapabilities } from "../js/parser/index.js";
import { convertDbmlDatabase } from "../js/parser/dbml-convert.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, "fixtures", `${name}.sql`), "utf8");

test("broken statement does not abort the rest of the script", async () => {
  const sql = "CREATE TABLE good_one (id INT PRIMARY KEY);\nCREATE TABLE broken (id);\nCREATE TABLE good_two (id INT PRIMARY KEY);";
  const result = await parseSql(sql, { dialect: "postgres", nspParse, dbmlParse });
  assert.equal(result.model.tables.length, 2);
  assert.equal(result.stats.failed, 1);
  const error = result.diagnostics.find((item) => item.severity === "error");
  assert.ok(error);
  assert.ok(error.line >= 2, "error points at the broken statement line");
  assert.equal(error.code, "statement_parse_error");
});

test("library failures fall back to the built-in parser", async () => {
  const failing = async () => {
    throw new Error("simulated library failure");
  };
  const result = await parseSql(fixture("postgres"), { dialect: "postgres", nspParse: failing });
  assert.equal(result.stats.failed, 0);
  assert.ok(result.stats.parsers["builtin-fallback"] > 0);
  assert.equal(result.model.tables.length, 4);
});

test("DBML fallback converts Oracle CREATE TABLE statements", async () => {
  const sql = 'CREATE TABLE "TENANTS" ("ID" NUMBER(10) NOT NULL, "NAME" VARCHAR2(120) NOT NULL, PRIMARY KEY ("ID"))';
  const database = await dbmlParse(sql, "oracle");
  const converted = convertDbmlDatabase(database, "oracle");
  assert.equal(converted.operations.length, 1);
  assert.equal(converted.operations[0].op, "createTable");
  assert.equal(converted.operations[0].table.name, "TENANTS");
  assert.equal(converted.operations[0].table.columns.length, 2);
});

test("auto-detect: confident for distinct dialects, explicit uncertainty for MySQL/MariaDB", () => {
  const postgres = detectDialect(fixture("postgres"));
  assert.equal(postgres.dialect, "postgres");
  assert.equal(postgres.confident, true);
  const oracle = detectDialect(fixture("oracle"));
  assert.equal(oracle.dialect, "oracle");
  assert.equal(oracle.confident, true);
  const tsql = detectDialect(fixture("sqlserver"));
  assert.equal(tsql.dialect, "sqlserver");
  assert.equal(tsql.confident, true);
  const sqlite = detectDialect(fixture("sqlite"));
  assert.equal(sqlite.dialect, "sqlite");
  assert.equal(sqlite.confident, true);
  const mariadb = detectDialect(fixture("mariadb"));
  assert.equal(mariadb.dialect, "mariadb");
  assert.equal(mariadb.confident, true);
  const mysql = detectDialect(fixture("mysql"));
  assert.equal(mysql.dialect, "mysql");
  assert.equal(mysql.confident, false, "MySQL/MariaDB are ambiguous without explicit MariaDB markers");
  assert.equal(mysql.ambiguousWith, "mariadb");
  const unknown = detectDialect("CREATE TABLE t (id INT);");
  assert.equal(unknown.dialect, null);
  assert.equal(unknown.confident, false);
});

test("capabilities publish tested syntax and known limits for all six DBMS", () => {
  const capabilities = getCapabilities();
  assert.deepEqual(Object.keys(capabilities).sort(), ["mariadb", "mysql", "oracle", "postgres", "sqlite", "sqlserver"]);
  for (const [dialect, capability] of Object.entries(capabilities)) {
    assert.ok(capability.label, `${dialect}: label`);
    assert.ok(Array.isArray(capability.testedSyntax) && capability.testedSyntax.length > 0, `${dialect}: tested syntax`);
    assert.ok(Array.isArray(capability.knownLimits) && capability.knownLimits.length > 0, `${dialect}: known limits`);
    assert.ok(capability.library, `${dialect}: library`);
  }
});
