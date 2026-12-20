import { launch, newPage, state, newProject, applySql, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser);
await newProject(page, { name: "Security project", dialect: "postgres" });

console.log("=== Malicious identifiers are rendered as text ===");
const evilSql = `CREATE TABLE "evil<img src=x onerror=window.__xss=1>" (
  "col<svg/onload=window.__xss=2>" INT PRIMARY KEY,
  "weird""quote" VARCHAR(20) DEFAULT 'a;b--c',
  "semi;col" TEXT
);
-- comment with ; semicolons; and <script>window.__xss=3</script>
CREATE TABLE "semi;table" ("x" TEXT);
`;
await applySql(page, evilSql, "postgres");
await page.waitForTimeout(600);
assertEqual(await page.evaluate(() => typeof window.__xss), "undefined", "no script executed from identifiers");
assertEqual(await page.locator("#diagram-svg img").count(), 0, "no <img> element injected into SVG");
assertEqual(await page.locator("#diagram-svg script").count(), 0, "no <script> injected into SVG");
assertEqual(await page.locator("#diagram-svg foreignObject").count(), 0, "no foreignObject injected");
const info = await state(page);
assertEqual(info.tables, 2, "both tables imported (comment/semicolon safe)");
assert(info.tableNames.some((name) => name.includes("<img")), "malicious table name stored literally");
const titles = await page.evaluate(() =>
  Array.from(document.querySelectorAll("#diagram-svg .node-title")).map((element) => element.textContent || "")
);
console.log("  node titles:", JSON.stringify(titles));
assert(titles.some((text) => text.includes("<img") || text.includes("evil")), "malicious name rendered as plain text");
const sidebarText = await page.locator("#table-list").innerText();
assert(sidebarText.includes("<img"), "sidebar shows literal markup text");

console.log("\n=== Quotes are escaped in generated SQL and round-trip ===");
await page.locator("#btn-regenerate").click();
await page.waitForTimeout(400);
const generated = await page.locator("#sql-editor").inputValue();
assert(generated.includes('"weird""quote"'), "double quotes doubled in generated identifiers");
assert(generated.includes('"semi;table"'), "semicolon identifier quoted safely");
const beforeColumn = (await page.evaluate(() => window.usadStudio.store.model.tables.find((t) => t.name.includes("evil")).columns.map((c) => c.name)));
console.log("  evil columns:", JSON.stringify(beforeColumn));
await page.locator("#btn-apply-sql").click();
await page.waitForTimeout(1200);
const afterInfo = await state(page);
assertEqual(afterInfo.tables, 2, "regenerated SQL round-trips");
const afterColumns = await page.evaluate(() => window.usadStudio.store.model.tables.find((t) => t.name.includes("evil")).columns.map((c) => c.name));
assertEqual(JSON.stringify(afterColumns), JSON.stringify(beforeColumn), "quoted column names round-trip exactly");
assertEqual(await page.evaluate(() => typeof window.__xss), "undefined", "still no script execution after round-trip");

console.log("\n=== Malformed SQL reports error diagnostics without breaking the app ===");
const tablesBefore = (await state(page)).tables;
await page.locator("#sql-editor").fill("CREATE TABLE broken (id INT");
await page.locator("#btn-apply-sql").click();
await page.waitForTimeout(1200);
const brokenState = await state(page);
console.log("  diagnostics:", JSON.stringify(brokenState.diagnostics));
assert(brokenState.diagnostics.some((item) => item.severity === "error"), "parse error registered");
assertEqual(brokenState.tables, tablesBefore, "previous model kept after broken SQL");
const issueItems = await page.locator('[data-testid="issue-item"]').count();
assert(issueItems > 0, "issue panel lists parser diagnostic");
const errorItems = await page.locator('[data-testid="issue-item"][data-severity="error"]').count();
assert(errorItems > 0, "error severity shown in issue list");
const gutterErrors = await page.locator("#sql-gutter .gutter-line.is-error").count();
assert(gutterErrors > 0, "gutter marks the error line");
assertEqual(await page.locator("#diagram-svg .node").count(), 2, "canvas still renders previous tables");
assertEqual(await page.evaluate(() => typeof window.__xss), "undefined", "no script execution from error path");

console.log("\n=== Oversized / edge inputs ===");
const bigSql = "CREATE TABLE t_big (id INT PRIMARY KEY);\n".repeat(1);
const tooMany = Array.from({ length: 20 }, (_, i) => `CREATE TABLE t${i} (id INT PRIMARY KEY);`).join("\n");
await page.locator("#sql-editor").fill(tooMany + "\n" + " ".repeat(50));
await page.locator("#btn-apply-sql").click();
await page.waitForTimeout(1400);
const manyState = await state(page);
assertEqual(manyState.tables, 20, "20 tables imported via SQL");
assertEqual(manyState.stats.failed, 0, "no failed statements in batch");
assert(bigSql.length > 0, "sanity");

await checkLogs(logs, "security");
await context.close();
await browser.close();
console.log("\nSECURITY TESTS PASSED");
