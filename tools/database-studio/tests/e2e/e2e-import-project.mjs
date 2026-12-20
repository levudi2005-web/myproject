import { readFileSync } from "node:fs";
import { launch, newPage, state, newProject, assert, assertEqual, checkLogs } from "./helpers.mjs";

const fixture = (name) => readFileSync(`/var/www/usad/myproject/tools/database-studio/tests/fixtures/${name}.sql`, "utf8");
const browser = await launch();
const { context, page, logs } = await newPage(browser);
await newProject(page, { name: "Import project tests", dialect: "postgres" });

console.log("=== Import dialog: project JSON / gzip ===");
const jsonPath = "/tmp/e2e/downloads/Export_project.usad.json";
const gzPath = "/tmp/e2e/downloads/Export_project.usad.json.gz";
await page.locator("#btn-import").click();
await page.waitForSelector(".modal");
await page.locator('[data-testid="import-tab-project"]').click();
await page.locator('[data-testid="import-project-file"]').setInputFiles(jsonPath);
await page.locator('[data-testid="import-submit"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 0, { timeout: 15000 });
await page.waitForTimeout(600);
let info = await state(page);
assertEqual(info.project, "Export project", "JSON project imported with its name");
assertEqual(info.tables, 4, "JSON project tables restored");
assertEqual(info.relations, 4, "JSON project relations restored");
const jsonProjectId = info.projectId;
assertEqual(await page.locator("#diagram-svg .node").count(), 4, "imported project rendered");

await page.locator("#btn-import").click();
await page.waitForSelector(".modal");
await page.locator('[data-testid="import-tab-project"]').click();
await page.locator('[data-testid="import-project-file"]').setInputFiles(gzPath);
await page.locator('[data-testid="import-submit"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 0, { timeout: 15000 });
await page.waitForTimeout(600);
info = await state(page);
assert(info.projectId !== jsonProjectId, "gzip project import creates a new project");
assertEqual(info.tables, 4, "gzip project tables restored");

console.log("\n=== SQL panel: auto detect button + format ===");
await page.locator("#sql-editor").fill(fixture("mysql"));
await page.locator("#btn-auto-detect").click();
await page.waitForSelector('[data-testid="dialect-choice"]', { timeout: 5000 });
await page.locator('[data-testid="dialect-choice"]').selectOption("mysql");
await page.locator('[data-testid="dialect-confirm"]').click();
await page.waitForTimeout(500);
assertEqual(await page.locator("#sql-dialect").inputValue(), "mysql", "auto-detect button updates dialect");

await page.locator("#sql-editor").fill(fixture("postgres"));
await page.locator("#btn-auto-detect").click();
await page.waitForTimeout(600);
assertEqual(await page.locator("#sql-dialect").inputValue(), "postgres", "confident auto-detect switches dialect without dialog");
assertEqual(await page.locator(".modal").count(), 0, "no dialog for confident detection");
const beforeFormat = await page.locator("#sql-editor").inputValue();
await page.locator("#btn-format").click();
await page.waitForTimeout(700);
const afterFormat = await page.locator("#sql-editor").inputValue();
console.log("  formatted SQL length:", beforeFormat.length, "->", afterFormat.length);
assert(afterFormat !== beforeFormat && afterFormat.includes("CREATE TABLE"), "SQL formatter reformats SQL");
const formattedToasts = await page.locator(".toast-message").allInnerTexts();
assert(formattedToasts.some((text) => text.includes("định dạng")), "format success toast shown");

console.log("\n=== Help dialog + licenses page ===");
await page.locator("#btn-help").click();
await page.waitForSelector(".modal");
const helpText = await page.locator(".modal").innerText();
assert(helpText.includes("Phím tắt"), "help dialog lists shortcuts");
assert(helpText.includes("Cú pháp đã kiểm thử"), "help dialog lists tested syntax");
assert(helpText.includes("Quyền riêng tư"), "help dialog lists privacy note");
const detailsCount = await page.locator(".modal details").count();
assertEqual(detailsCount, 6, "help lists capabilities for six DBMS");
await page.locator(".modal-footer .button").click();

const response = await page.goto("https://usad.duckdns.org/tools/database-studio/licenses.html", { waitUntil: "domcontentloaded" });
assertEqual(response.status(), 200, "licenses page returns 200");
const licensesText = await page.locator("body").innerText();
assert(licensesText.includes("node-sql-parser") && licensesText.includes("elkjs") && licensesText.includes("Dexie.js"), "licenses page lists vendored libraries");
assert(await page.locator("table tbody tr").count() >= 12, "licenses table lists all pinned libraries");
await page.locator("#theme-toggle").click();
assertEqual(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "licenses page theme toggle works");

await checkLogs(logs, "import-project");
await context.close();
await browser.close();
console.log("\nIMPORT PROJECT / DETECT / HELP / LICENSES TESTS PASSED");
