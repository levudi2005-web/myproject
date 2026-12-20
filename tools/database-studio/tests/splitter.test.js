import test from "node:test";
import assert from "node:assert/strict";
import { splitSqlStatements, stripComments } from "../js/splitter.js";

test("splits statements on top-level semicolons with line numbers", () => {
  const sql = "CREATE TABLE a (id INT);\n\nCREATE TABLE b (\n  id INT\n);";
  const result = splitSqlStatements(sql, "postgres");
  assert.equal(result.statements.length, 2);
  assert.equal(result.statements[0].startLine, 1);
  assert.equal(result.statements[1].startLine, 3);
  assert.match(result.statements[1].text, /CREATE TABLE b/);
  assert.equal(result.statements[1].endLine, 5);
});

test("keeps semicolons inside strings, comments, identifiers and parentheses", () => {
  const sql = [
    "CREATE TABLE \"a;b\" (x TEXT DEFAULT 'one;two');",
    "-- comment; with semicolon",
    "CREATE TABLE /* block; comment */ second (y INT);",
    "CREATE TABLE third (z INT DEFAULT (1 + 2));"
  ].join("\n");
  const result = splitSqlStatements(sql, "postgres");
  assert.equal(result.statements.length, 3);
  assert.match(result.statements[0].text, /'one;two'/);
  assert.match(result.statements[1].text, /second/);
  assert.match(result.statements[2].text, /third/);
});

test("handles quotes, escaped quotes, backticks, brackets and dollar quotes", () => {
  const mysql = "INSERT INTO `t` VALUES ('it''s; ok', \"x;y\"); CREATE TABLE `b` (`id` INT);";
  assert.equal(splitSqlStatements(mysql, "mysql").statements.length, 2);
  const sqlserver = "CREATE TABLE [a;b] ([x] INT);\nGO\nCREATE TABLE [c] ([y] INT);";
  const tsql = splitSqlStatements(sqlserver, "sqlserver");
  assert.equal(tsql.statements.length, 2);
  assert.match(tsql.statements[0].text, /\[a;b\]/);
  assert.match(tsql.statements[1].text, /CREATE TABLE \[c\]/);
  const pg = "CREATE FUNCTION f() RETURNS int AS $body$ SELECT 1; $body$ LANGUAGE sql;\nCREATE TABLE t (id INT);";
  const pgResult = splitSqlStatements(pg, "postgres");
  assert.equal(pgResult.statements.length, 2);
  assert.match(pgResult.statements[0].text, /\$body\$/);
  assert.match(pgResult.statements[1].text, /CREATE TABLE t/);
});

test("reports unterminated strings and truncates oversized input", () => {
  const unterminated = splitSqlStatements("CREATE TABLE t (x TEXT DEFAULT 'oops);", "postgres");
  assert.ok(unterminated.errors.some((error) => /Unterminated/.test(error.message)));
  const many = Array.from({ length: 5100 }, (_, index) => `CREATE TABLE t${index} (id INT);`).join("\n");
  const truncated = splitSqlStatements(many, "postgres");
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.statements.length, 5000);
  assert.ok(truncated.errors.some((error) => /Statement limit/.test(error.message)));
});

test("stripComments removes comments without destroying content", () => {
  assert.equal(stripComments("-- hi\nSELECT 1 /* x */"), "SELECT 1");
});
