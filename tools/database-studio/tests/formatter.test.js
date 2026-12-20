import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { formatSql, LANGUAGE_BY_DIALECT } from "../js/formatter.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const vendorRoot = path.resolve(here, "../vendor");

function loadFormatter() {
  const ctx = { console };
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(path.join(vendorRoot, "sql-formatter/sql-formatter.min.js"), "utf8"), ctx, {
    filename: "sql-formatter.min.js"
  });
  return ctx.sqlFormatter;
}

test("formatter wraps sql-formatter for all six dialects without changing SQL semantics", () => {
  const original = globalThis.sqlFormatter;
  try {
    globalThis.sqlFormatter = loadFormatter();
    for (const dialect of ["postgres", "mysql", "mariadb", "oracle", "sqlserver", "sqlite"]) {
      assert.ok(LANGUAGE_BY_DIALECT[dialect], `${dialect}: language mapping`);
      const result = formatSql("select a, b from users where id = 1 and note = 'a; b'", dialect);
      assert.equal(result.formatted, true, `${dialect}: formatted`);
      assert.equal(result.error, null, `${dialect}: no error`);
      assert.match(result.sql, /SELECT/i);
      assert.match(result.sql, /'a; b'/);
      assert.match(result.sql, /FROM/i);
      assert.match(result.sql, /\n/);
    }
    const upper = formatSql("select id from t", "postgres", { keywordCase: "upper" });
    assert.match(upper.sql, /SELECT/);
    const lower = formatSql("SELECT ID FROM T", "postgres", { keywordCase: "lower" });
    assert.match(lower.sql, /select/);
  } finally {
    globalThis.sqlFormatter = original;
  }
});

test("formatter reports unavailability instead of throwing", () => {
  const original = globalThis.sqlFormatter;
  try {
    delete globalThis.sqlFormatter;
    const result = formatSql("SELECT 1", "postgres");
    assert.equal(result.formatted, false);
    assert.equal(result.error, "formatter_unavailable");
    assert.equal(result.sql, "SELECT 1");
  } finally {
    globalThis.sqlFormatter = original;
  }
});
