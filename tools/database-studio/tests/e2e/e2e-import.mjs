import { readFileSync, mkdirSync } from "node:fs";
import { launch, newPage, state, newProject, applySql, assert, assertEqual, checkLogs } from "./helpers.mjs";

mkdirSync("/tmp/e2e/shots", { recursive: true });
const browser = await launch();
const fixtures = {
  postgres: { tables: 4, columns: 20, relations: 4 },
  mysql: { tables: 4, columns: 20, relations: 4 },
  mariadb: { tables: 4, columns: 19, relations: 4 },
  oracle: { tables: 4, columns: 22, relations: 4 },
  sqlserver: { tables: 4, columns: 18, relations: 4 },
  sqlite: { tables: 4, columns: 18, relations: 4 }
};

for (const dialect of Object.keys(fixtures)) {
  console.log(`\n=== Fixture import: ${dialect} ===`);
  const { context, page, logs } = await newPage(browser);
  const sql = readFileSync(`/var/www/usad/myproject/tools/database-studio/tests/fixtures/${dialect}.sql`, "utf8");
  await newProject(page, { name: `Fixture ${dialect}`, dialect });
  await applySql(page, sql, dialect);
  const info = await state(page);
  const expected = fixtures[dialect];
  assertEqual(info.tables, expected.tables, `${dialect} tables`);
  assertEqual(info.columns, expected.columns, `${dialect} columns`);
  assertEqual(info.relations, expected.relations, `${dialect} relations`);
  assertEqual(info.stats.failed, 0, `${dialect} failed statements`);
  if (dialect === "oracle") {
    assert(info.stats.parsers.builtin > 0 || info.stats.parsers.dbml > 0, "oracle parsed by builtin/dbml");
  } else {
    assert(info.stats.parsers["node-sql-parser"] > 0, `${dialect} parsed by node-sql-parser`);
  }
  const nodeCount = await page.locator("#diagram-svg .node").count();
  const edgeCount = await page.locator("#diagram-svg .edge").count();
  assertEqual(nodeCount, expected.tables, `${dialect} rendered nodes`);
  assertEqual(edgeCount, expected.relations, `${dialect} rendered edges`);
  const badTransforms = await page.evaluate(() =>
    Array.from(document.querySelectorAll("#diagram-svg .node, #diagram-svg .edge-line")).filter((el) => {
      const value = el.getAttribute("transform") || el.getAttribute("d") || "";
      return value.includes("NaN") || value.includes("undefined");
    }).length
  );
  assertEqual(badTransforms, 0, `${dialect} no NaN geometry`);
  await page.screenshot({ path: `/tmp/e2e/shots/import-${dialect}.png` });
  await checkLogs(logs, `import-${dialect}`);
  await context.close();
}

await browser.close();
console.log("\nALL 6 DBMS IMPORT TESTS PASSED");
