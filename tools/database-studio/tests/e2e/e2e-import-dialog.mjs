import { readFileSync } from "node:fs";
import { launch, newPage, state, newProject, assert, assertEqual, checkLogs } from "./helpers.mjs";

const fixture = (name) => readFileSync(`/var/www/usad/myproject/tools/database-studio/tests/fixtures/${name}.sql`, "utf8");
const browser = await launch();
const { context, page, logs } = await newPage(browser);
await newProject(page, { name: "Import dialog project", dialect: "postgres" });

console.log("=== Import dialog: SQL paste + auto detect (confident) ===");
await page.locator("#btn-import").click();
await page.waitForSelector(".modal");
await page.locator('[data-testid="import-sql-text"]').fill(fixture("postgres"));
await page.locator('[data-testid="import-submit"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 0, { timeout: 15000 });
await page.waitForTimeout(500);
let info = await state(page);
assertEqual(info.tables, 4, "postgres SQL imported via dialog");
assertEqual(info.dialect, "postgres", "auto-detected postgres");
assert(info.stats.parsers["node-sql-parser"] > 0, "dialog import used node-sql-parser");

console.log("\n=== Import dialog: uncertain detection (MySQL) + manual choice ===");
await page.locator("#btn-import").click();
await page.waitForSelector(".modal");
await page.locator('[data-testid="import-sql-text"]').fill(fixture("mysql"));
await page.locator('[data-testid="import-submit"]').click();
await page.waitForSelector('[data-testid="dialect-choice"]', { timeout: 5000 });
const uncertainTitle = await page.locator(".modal").last().locator(".modal-title").innerText();
console.log("  uncertain dialog:", uncertainTitle);
assert(uncertainTitle.includes("Không thể nhận diện"), "uncertain dialect dialog shown");
await page.locator('[data-testid="dialect-choice"]').selectOption("mysql");
await page.locator('[data-testid="dialect-confirm"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 0, { timeout: 15000 });
await page.waitForTimeout(600);
info = await state(page);
assertEqual(info.dialect, "mysql", "manual mysql dialect applied");
assertEqual(info.tables, 4, "mysql SQL imported into new project");
assert(info.tableNames.includes("user_roles"), "mysql junction table imported");
assertEqual(await page.locator("#sql-dialect").inputValue(), "mysql", "SQL dialect selector updated");

console.log("\n=== Import dialog: .sql file (Oracle) ===");
await page.locator("#btn-import").click();
await page.waitForSelector(".modal");
await page.locator('[data-testid="import-tab-file"]').click();
await page.waitForTimeout(200);
await page.locator('[data-testid="import-sql-file"]').setInputFiles("/var/www/usad/myproject/tools/database-studio/tests/fixtures/oracle.sql");
await page.locator('[data-testid="import-submit"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 0, { timeout: 15000 });
await page.waitForTimeout(700);
info = await state(page);
console.log("  project:", info.project, "| dialect:", info.dialect, "| tables:", info.tables);
assertEqual(info.project, "oracle", "project named after .sql file");
assertEqual(info.dialect, "oracle", "oracle auto-detected from file");
assertEqual(info.tables, 4, "oracle file imported");
assert(info.tableNames.includes("TENANTS") && info.tableNames.includes("USERS"), "oracle tables imported");

await checkLogs(logs, "import-dialog");
await context.close();
await browser.close();
console.log("\nIMPORT DIALOG TESTS PASSED");
