import {
  addShape,
  assert,
  assertEqual,
  checkLogs,
  launch,
  newPage,
  state
} from "./helpers.mjs";

const browser = await launch();
const { page, logs } = await newPage(browser);
page.on("dialog", (dialog) => dialog.accept());
console.log("Scenario: projects, autosave and persistence");

let current = await state(page);
assert(Boolean(current.projectId), "initial project created");
const firstId = current.projectId;
assert(current.backend.length > 0, `storage backend reported: ${current.backend}`);

await addShape(page, "rect");
await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.dataset.state === "saved", {
  timeout: 6000
});
assertEqual(await page.locator('[data-testid="status-save"]').getAttribute("data-state"), "saved", "autosave reaches saved state");

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1");
await page.waitForTimeout(400);
current = await state(page);
assertEqual(current.projectId, firstId, "reload restores active project");
assertEqual(current.nodes, 1, "reload restores saved nodes");

// Rename current project via dialog
await page.locator('[data-testid="open-projects"]').click();
await page.waitForSelector('[data-testid="project-list"]');
await page.locator(".project-row.is-current [data-testid=\"project-rename\"]").click();
const prompt = page.locator("#modal-root .modal").last();
await prompt.locator("input.text-input").fill("Kế hoạch A");
await prompt.locator("button.button-primary").click();
await page.waitForTimeout(500);
assert(
  (await page.locator('[data-testid="project-list"]').textContent()).includes("Kế hoạch A"),
  "rename updates project list"
);
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
current = await state(page);
assertEqual(current.metaName, "Kế hoạch A", "rename syncs diagram meta name");

// Create new project; current model resets and list grows
await page.locator('[data-testid="open-projects"]').click();
await page.waitForSelector('[data-testid="project-new"]');
await page.locator('[data-testid="project-new"]').click();
await page.waitForTimeout(500);
assertEqual(await page.locator("#modal-root .modal-overlay").count(), 0, "new project closes projects dialog");
current = await state(page);
assertEqual(current.nodes, 0, "new project starts empty");
assert(current.projectId !== firstId, "new project has a new id");
const secondId = current.projectId;

// Rename new project, then duplicate it
await page.evaluate(() => window.usadStudio.projects.renameProject("Bản nháp"));
await page.waitForTimeout(350);
await page.locator('[data-testid="open-projects"]').click();
await page.waitForSelector('[data-testid="project-list"]');
assertEqual(await page.locator(".project-row").count(), 2, "two projects listed");
assert((await page.locator('[data-testid="projects-count"]').textContent()).includes("2"), "project count chip shows 2");

await page.locator(".project-row.is-current [data-testid=\"project-duplicate\"]").click();
const dupPrompt = page.locator("#modal-root .modal").last();
await dupPrompt.locator("input.text-input").fill("Bản sao");
await dupPrompt.locator("button.button-primary").click();
await page.waitForTimeout(500);
assertEqual(await page.locator(".project-row").count(), 3, "duplicate adds a project row");
assert((await page.locator('[data-testid="project-list"]').textContent()).includes("Bản sao"), "duplicate visible in list");

// Search filter
await page.locator('[data-testid="projects-search"]').fill("Kế hoạch");
await page.waitForTimeout(180);
assertEqual(await page.locator(".project-row").count(), 1, "project search filters rows");
await page.locator('[data-testid="projects-search"]').fill("");
await page.waitForTimeout(180);

// Open original project from list
const originalRow = page.locator(".project-row", { hasText: "Kế hoạch A" }).first();
await originalRow.locator('[data-testid="project-open"]').click();
await page.waitForTimeout(500);
current = await state(page);
assertEqual(current.projectId, firstId, "open project switches current project");
assertEqual(current.nodes, 1, "opened project restores its diagram");

// Delete a non-current duplicate
await page.locator('[data-testid="open-projects"]').click();
await page.waitForSelector('[data-testid="project-list"]');
const duplicateRow = page.locator(".project-row", { hasText: "Bản sao" }).first();
await duplicateRow.locator('[data-testid="project-delete"]').click();
const confirm = page.locator("#modal-root .modal").last();
await confirm.locator("button.button-danger").click();
await page.waitForTimeout(500);
assertEqual(await page.locator(".project-row").count(), 2, "delete removes project row");
assert(!(await page.locator('[data-testid="project-list"]').textContent()).includes("Bản sao"), "deleted project gone from list");

// Delete current project; remaining project becomes active
await page.locator(".project-row.is-current [data-testid=\"project-delete\"]").click();
const confirm2 = page.locator("#modal-root .modal").last();
await confirm2.locator("button.button-danger").click();
await page.waitForTimeout(600);
current = await state(page);
assertEqual(current.projectId, secondId, "deleting current falls back to another project");
assertEqual(current.nodes, 0, "fallback project loads its own empty model");
await page.keyboard.press("Escape");
await page.waitForTimeout(300);

// Ctrl+S force saves
await addShape(page, "diamond");
await page.keyboard.press("Control+s");
await page.waitForTimeout(450);
assertEqual(await page.locator('[data-testid="status-save"]').getAttribute("data-state"), "saved", "Ctrl+S saves immediately");

await checkLogs(logs, "storage");
await browser.close();
console.log("PASS storage");
