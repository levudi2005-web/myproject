import { mkdirSync } from "node:fs";
import { launch, newPage, state, newProject, assert, assertEqual, checkLogs } from "./helpers.mjs";

mkdirSync("/tmp/e2e/shots", { recursive: true });
const browser = await launch();
const { context, page, logs } = await newPage(browser);
await newProject(page, { name: "Performance 100 tables", dialect: "postgres" });

console.log("=== Build 100-table SQL ===");
const statements = [];
for (let i = 0; i < 100; i += 1) {
  const name = `perf_table_${String(i).padStart(3, "0")}`;
  const parent = i > 0 ? `,\n  parent_id INT,\n  CONSTRAINT fk_${name}_parent FOREIGN KEY (parent_id) REFERENCES perf_table_${String(i - 1).padStart(3, "0")} (id)` : "";
  statements.push(`CREATE TABLE ${name} (\n  id SERIAL PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  amount DECIMAL(10,2) DEFAULT 0,\n  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP${parent}\n);`);
  statements.push(`CREATE INDEX idx_${name}_name ON ${name} (name);`);
}
const bigSql = statements.join("\n");
console.log("  SQL size:", bigSql.length, "bytes; statements:", statements.length);

await page.locator("#sql-dialect").selectOption("postgres");
// Simulate a real paste (single input event) instead of Playwright fill(), which dispatches ~1800 incremental input events.
await page.evaluate((sql) => {
  const area = document.getElementById("sql-editor");
  area.value = sql;
  area.dispatchEvent(new Event("input", { bubbles: true }));
}, bigSql);
const started = Date.now();
await page.locator("#btn-apply-sql").click();
await page.waitForFunction(() => window.usadStudio.store.parseStats && window.usadStudio.store.parseStats.statements === 200, { timeout: 60000 });
await page.waitForFunction(() => document.querySelectorAll("#diagram-svg .edge").length === 99, { timeout: 60000 });
const elapsed = Date.now() - started;
const info = await state(page);
console.log("  parse + render elapsed:", elapsed, "ms; parser duration:", info.stats.durationMs, "ms");
assertEqual(info.tables, 100, "100 tables imported");
assertEqual(info.relations, 99, "99 relations imported");
assertEqual(info.stats.failed, 0, "no failed statements");
assert(elapsed < 30000, "100-table import + render completes in reasonable time");
assertEqual(await page.locator("#diagram-svg .node").count(), 100, "100 nodes rendered");
assertEqual(await page.locator("#diagram-svg .edge").count(), 99, "99 edges rendered");
const bad = await page.evaluate(() =>
  Array.from(document.querySelectorAll("#diagram-svg .node, #diagram-svg .edge-line")).filter((el) => {
    const value = el.getAttribute("transform") || el.getAttribute("d") || "";
    return value.includes("NaN") || value.includes("undefined");
  }).length
);
assertEqual(bad, 0, "no NaN geometry at 100 tables");
await page.screenshot({ path: "/tmp/e2e/shots/perf-100-imported.png" });

console.log("\n=== Auto layout at 100 tables ===");
const layoutStart = Date.now();
await page.locator("#btn-auto-layout").click();
await page.waitForFunction(
  () => Array.from(document.querySelectorAll(".toast-message")).some((el) => el.textContent.includes("ELK") || el.textContent.includes("dự phòng")),
  { timeout: 90000 }
);
const layoutElapsed = Date.now() - layoutStart;
console.log("  layout elapsed:", layoutElapsed, "ms");
const toasts = await page.locator(".toast-message").allInnerTexts();
console.log("  layout toast:", JSON.stringify(toasts[toasts.length - 1]));
assert(layoutElapsed < 60000, "100-table ELK layout completes under 60s");
await page.waitForTimeout(600);
assertEqual(await page.locator("#diagram-svg .node").count(), 100, "nodes remain rendered after layout");
await page.screenshot({ path: "/tmp/e2e/shots/perf-100-layout.png" });

console.log("\n=== Drag update timing at 100 tables ===");
const firstNode = page.locator("#diagram-svg .node").first();
await page.locator("#btn-fit").click();
await page.waitForTimeout(300);
const box = await firstNode.boundingBox();
const dragStart = Date.now();
await page.mouse.move(box.x + box.width / 2, box.y + 10);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 120, box.y + 90, { steps: 12 });
await page.waitForTimeout(100);
await page.mouse.up();
await page.waitForTimeout(350);
console.log("  drag gesture elapsed:", Date.now() - dragStart, "ms");
assert(Date.now() - dragStart < 5000, "drag gesture remains responsive with 100 tables");

await checkLogs(logs, "performance");
await context.close();
await browser.close();
console.log("\nPERFORMANCE TESTS PASSED");
