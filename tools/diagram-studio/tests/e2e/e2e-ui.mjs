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
console.log("Scenario: language, theme, panels and help");

let current = await state(page);
assertEqual(current.lang, "vi", "default language is Vietnamese");
assertEqual(current.theme, "light", "default theme is light");
assertEqual(await page.locator('[data-testid="toggle-grid"]').getAttribute("aria-pressed"), "true", "grid starts enabled");

await page.locator("#language-en").click();
await page.waitForTimeout(300);
assertEqual((await state(page)).lang, "en", "language switch updates document lang");
assertEqual(await page.locator('[data-testid="toggle-grid"]').getAttribute("aria-pressed"), "true", "toggle state stable after language switch");
assert(
  (await page.locator('[data-testid="open-help"]').getAttribute("aria-label")).toLowerCase().includes("help"),
  "toolbar translated to English"
);
await page.keyboard.press("F1");
await page.waitForSelector(".help-dialog");
const helpRows = await page.locator(".help-dialog .help-list").first().locator("li").count();
assertEqual(helpRows, 11, "help dialog lists keyboard shortcuts");
await page.keyboard.press("Escape");
await page.waitForTimeout(200);

await page.locator("#theme-dark").click();
await page.waitForTimeout(250);
assertEqual((await state(page)).theme, "dark", "theme switch applies dark theme");
assertEqual(await page.locator("#theme-dark").getAttribute("aria-pressed"), "true", "dark theme button pressed");

// Reload keeps language and theme preferences
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1");
await page.waitForTimeout(350);
current = await state(page);
assertEqual(current.lang, "en", "language preference persists after reload");
assertEqual(current.theme, "dark", "theme preference persists after reload");
await page.locator("#language-vi").click();
await page.locator("#theme-light").click();
await page.waitForTimeout(250);

// Grid toggle updates model + visual class, persists through reload
await page.locator('[data-testid="toggle-grid"]').click();
await page.waitForTimeout(250);
assertEqual((await state(page)).settings.grid, false, "grid toggle updates model setting");
assertEqual(await page.locator('[data-testid="toggle-grid"]').getAttribute("aria-pressed"), "false", "grid toggle aria-pressed false");
assertEqual(await page.locator(".canvas-area").evaluate((el) => el.classList.contains("no-grid")), true, "canvas grid hidden");
await page.waitForTimeout(900);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1");
await page.waitForTimeout(350);
assertEqual((await state(page)).settings.grid, false, "grid setting persists after reload");
await page.locator('[data-testid="toggle-grid"]').click();
await page.waitForTimeout(200);
assertEqual((await state(page)).settings.grid, true, "grid toggle back on");

// Minimap toggle
const minimapVisible = await page.locator("#minimap").isVisible();
if (minimapVisible) {
  await page.locator('[data-testid="toggle-minimap"]').click();
  await page.waitForTimeout(180);
  assertEqual(await page.locator("#minimap").isVisible(), false, "minimap hides");
  await page.locator('[data-testid="toggle-minimap"]').click();
  await page.waitForTimeout(180);
  assertEqual(await page.locator("#minimap").isVisible(), true, "minimap shows again");
}

// Sidebar + inspector toggles
await page.locator('[data-testid="toggle-sidebar"]').click();
await page.waitForTimeout(180);
assertEqual(await page.locator("#studio-main").evaluate((el) => el.classList.contains("hide-sidebar")), true, "sidebar hides");
assertEqual(await page.locator('[data-testid="toggle-sidebar"]').getAttribute("aria-pressed"), "false", "sidebar toggle pressed false");
await page.locator('[data-testid="toggle-sidebar"]').click();
await page.waitForTimeout(180);
assertEqual(await page.locator("#studio-main").evaluate((el) => el.classList.contains("hide-sidebar")), false, "sidebar shows");
await page.locator('[data-testid="toggle-inspector"]').click();
await page.waitForTimeout(180);
assertEqual(await page.locator("#studio-main").evaluate((el) => el.classList.contains("hide-inspector")), true, "inspector hides");
await page.locator('[data-testid="toggle-inspector"]').click();
await page.waitForTimeout(180);

// Shape palette category filter
const allShapes = await page.locator('[data-testid^="shape-"]').count();
await page.locator('[data-testid="shape-category"]').selectOption("flowchart");
await page.waitForTimeout(200);
const filteredShapes = await page.locator('[data-testid^="shape-"]').count();
assert(filteredShapes > 0 && filteredShapes < allShapes, `category filter narrows shapes (${filteredShapes}/${allShapes})`);
await page.locator('[data-testid="shape-category"]').selectOption("all");
await page.waitForTimeout(200);

// Empty-state buttons
await page.locator('[data-testid="empty-add"]').click();
await page.waitForTimeout(220);
assertEqual((await state(page)).nodes, 1, "empty-state add button inserts a shape");
await addShape(page, "text");
assertEqual((await state(page)).nodes, 2, "palette adds second shape");

// Delete button disabled state follows selection
await page.keyboard.press("Escape");
await page.waitForTimeout(150);
assertEqual(await page.locator('[data-testid="delete-selection"]').isDisabled(), true, "delete disabled without selection");
await page.keyboard.press("Control+a");
await page.waitForTimeout(150);
assertEqual(await page.locator('[data-testid="delete-selection"]').isDisabled(), false, "delete enabled with selection");
await page.keyboard.press("Escape");

await checkLogs(logs, "ui");
await browser.close();
console.log("PASS ui");
