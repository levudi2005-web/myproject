import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseSql } from "../js/parser/index.js";
import { generateSql } from "../js/generator/index.js";
import { nspParse, dbmlParse } from "./helpers/node-libs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => readFileSync(path.join(here, "fixtures", `${name}.sql`), "utf8");
const DIALECTS = ["postgres", "mysql", "mariadb", "oracle", "sqlserver", "sqlite"];
const EXPECTED = {
  postgres: { tables: 4, columns: 20, relations: 4 },
  mysql: { tables: 4, columns: 20, relations: 4 },
  mariadb: { tables: 4, columns: 19, relations: 4 },
  oracle: { tables: 4, columns: 22, relations: 4 },
  sqlserver: { tables: 4, columns: 18, relations: 4 },
  sqlite: { tables: 4, columns: 18, relations: 4 }
};

for (const dialect of DIALECTS) {
  test(`${dialect}: same-dialect round trip and cross-dialect export re-parse cleanly`, async () => {
    const parsed = await parseSql(fixture(dialect), { dialect, nspParse, dbmlParse });
    const same = generateSql(parsed.model, dialect);
    assert.ok(same.sql.includes("CREATE TABLE"), `${dialect}: SQL generated`);
    const reparsed = await parseSql(same.sql, { dialect, nspParse, dbmlParse });
    assert.equal(reparsed.stats.failed, 0, `${dialect}: round-trip failed statements`);
    assert.equal(reparsed.model.tables.length, EXPECTED[dialect].tables, `${dialect}: round-trip tables`);
    assert.equal(reparsed.model.relations.length, EXPECTED[dialect].relations, `${dialect}: round-trip relations`);
    const columns = reparsed.model.tables.reduce((sum, table) => sum + table.columns.length, 0);
    assert.equal(columns, EXPECTED[dialect].columns, `${dialect}: round-trip columns`);

    for (const target of DIALECTS) {
      if (target === dialect) continue;
      const cross = generateSql(parsed.model, target);
      const crossParsed = await parseSql(cross.sql, { dialect: target, nspParse, dbmlParse });
      const crossErrors = crossParsed.diagnostics.filter((item) => item.severity === "error");
      assert.equal(crossErrors.length, 0, `${dialect} -> ${target}: no parse errors`);
      assert.equal(crossParsed.model.tables.length, EXPECTED[dialect].tables, `${dialect} -> ${target}: tables`);
      assert.equal(crossParsed.model.relations.length, EXPECTED[dialect].relations, `${dialect} -> ${target}: relations`);
    }
  });
}
