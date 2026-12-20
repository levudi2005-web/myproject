import { launch, newPage, state, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser);

console.log("=== Project manager: create, autosave, reload ===");
await page.locator("#btn-projects").click();
await page.waitForSelector(".modal");
assert((await page.locator(".project-manager").count()) === 1, "project manager dialog opens");
await page.locator('[data-testid="project-new"]').click();
await page.locator(".modal input.text-input").last().waitFor({ timeout: 5000 });
await page.locator(".modal").last().locator("input.text-input").fill("Alpha project");
await page.locator(".modal").last().locator(".modal-footer .button-primary").click();
await page.waitForTimeout(800);
let info = await state(page);
assertEqual(info.project, "Alpha project", "new project created via UI");
assertEqual(await page.locator("#project-name").innerText(), "Alpha project", "header shows project name");

await page.locator("#btn-new-table").click();
await page.waitForTimeout(300);
await page.locator('[data-testid="table-name"]').fill("alpha_table");
await page.locator('[data-testid="table-name"]').press("Enter");
await page.waitForTimeout(1400);
const savedState = await page.locator("#status-save").innerText();
console.log("  save state:", savedState, "| backend:", await page.locator("#status-backend").innerText());
assert(savedState.includes("Đã lưu") || savedState.includes("Saved"), "autosave reports saved");
assert((await page.locator("#status-backend").innerText()).includes("IndexedDB"), "IndexedDB backend active");
const projectId = (await state(page)).projectId;

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.usadStudio && document.querySelector("#status-counts")?.textContent?.length > 0, { timeout: 20000 });
await page.waitForTimeout(800);
info = await state(page);
assertEqual(info.projectId, projectId, "reload reopens the last saved project");
assertEqual(info.project, "Alpha project", "project name restored after reload");
assertEqual(info.tableNames.includes("alpha_table"), true, "table restored after reload");
assertEqual(await page.locator("#diagram-svg .node").count(), 1, "canvas restored after reload");

console.log("\n=== Duplicate / rename / delete projects ===");
await page.locator("#btn-projects").click();
await page.waitForSelector(".modal");
assert((await page.locator(".project-row").count()) >= 1, "project listed in manager");
await page.locator('[data-testid="project-duplicate"]').first().click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 2, { timeout: 5000 });
const dupInput = page.locator(".modal").last().locator("input.text-input");
const dupValue = await dupInput.inputValue();
console.log("  duplicate name prefilled:", dupValue);
assert(dupValue.includes("copy"), "duplicate dialog prefilled with copy name");
await page.locator(".modal").last().locator(".modal-footer .button-primary").click();
await page.waitForTimeout(900);
assert((await page.locator(".project-row").count()) >= 2, "duplicate project listed");
const namesAfterDup = await page.locator(".project-name").allInnerTexts();
console.log("  projects:", JSON.stringify(namesAfterDup));
assert(namesAfterDup.includes(dupValue), "duplicated project present");

const duplicateRow = page.locator(".project-row").filter({ hasText: dupValue }).first();
await duplicateRow.locator('[data-testid="project-rename"]').click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 2, { timeout: 5000 });
await page.locator(".modal").last().locator("input.text-input").fill("Renamed copy");
await page.locator(".modal").last().locator(".modal-footer .button-primary").click();
await page.waitForTimeout(900);
assert((await page.locator(".project-name").allInnerTexts()).includes("Renamed copy"), "project renamed in manager");

await page.locator(".project-row", { hasText: "Renamed copy" }).locator('[data-testid="project-open"]').click();
await page.waitForTimeout(800);
assertEqual((await state(page)).project, "Renamed copy", "opened duplicated project");
await page.locator("#btn-projects").click();
await page.waitForSelector(".modal");
await page.locator(".project-row", { hasText: "Renamed copy" }).locator('[data-testid="project-delete"]').first().click();
await page.waitForFunction(() => document.querySelectorAll(".modal").length === 2, { timeout: 5000 });
await page.locator(".modal").last().locator(".modal-footer .button-danger").click();
await page.waitForTimeout(1000);
const namesAfterDelete = await page.locator(".project-name").allInnerTexts();
console.log("  after delete:", JSON.stringify(namesAfterDelete));
assert(!namesAfterDelete.includes("Renamed copy"), "deleted project removed from manager");
assertEqual((await state(page)).project === "Renamed copy", false, "current project switched to a remaining project");
await page.locator(".modal-footer .button").filter({ hasText: /Đóng|Close/ }).last().click();
await page.waitForTimeout(300);

await checkLogs(logs, "storage");
await context.close();
await browser.close();
console.log("\nSTORAGE TESTS PASSED");
