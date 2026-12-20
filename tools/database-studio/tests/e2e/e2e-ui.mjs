import { launch, newPage, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser, { viewport: { width: 1366, height: 768 } });

console.log("=== Empty state ===");
assert(await page.locator("#canvas-empty").isVisible(), "empty state visible on new project");
assertEqual(await page.locator("#diagram-svg .node").count(), 0, "no nodes initially");
await page.locator("#btn-empty-add-table").click();
await page.waitForTimeout(400);
assert(!(await page.locator("#canvas-empty").isVisible()), "empty state hidden after adding a table");
assertEqual(await page.locator("#diagram-svg .node").count(), 1, "canvas renders the new table");

console.log("\n=== Context menu + modal escape ===");
const svgBox = await page.locator("#diagram-svg").boundingBox();
await page.mouse.click(svgBox.x + svgBox.width - 40, svgBox.y + svgBox.height - 90, { button: "right" });
await page.waitForSelector(".context-menu");
const menuItems = await page.locator(".context-item").allInnerTexts();
console.log("  canvas context menu:", JSON.stringify(menuItems));
assert(menuItems.length >= 5, "canvas context menu lists actions");
await page.mouse.click(svgBox.x + 30, svgBox.y + 40);
await page.waitForTimeout(250);
assertEqual(await page.locator(".context-menu").count(), 0, "context menu closes on outside click");

const nodeBox = await page.locator("#diagram-svg .node").first().boundingBox();
await page.mouse.click(nodeBox.x + 40, nodeBox.y + 12, { button: "right" });
await page.waitForSelector(".context-menu");
const nodeMenu = await page.locator(".context-item").allInnerTexts();
console.log("  node context menu:", JSON.stringify(nodeMenu));
assert(nodeMenu.some((text) => text.includes("Xóa bảng") || text.includes("Delete table")), "node context menu contains delete table");
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
assertEqual(await page.locator(".context-menu").count(), 0, "Escape closes context menu");

await page.locator("#btn-export").click();
await page.waitForSelector(".modal");
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
assertEqual(await page.locator(".modal").count(), 0, "Escape closes modal dialog");

console.log("\n=== Theme light/dark ===");
const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
await page.locator("#theme-dark").click();
await page.waitForTimeout(250);
assertEqual(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "dark theme applied");
const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
console.log("  body bg:", lightBg, "->", darkBg);
assert(lightBg !== darkBg, "dark theme changes page background");
assertEqual(await page.evaluate(() => localStorage.getItem("usad_theme")), "dark", "theme persisted to localStorage");
const darkNodeFill = await page.evaluate(() => getComputedStyle(document.querySelector("#diagram-svg .node-header")).fill);
console.log("  dark node header fill:", darkNodeFill);
await page.screenshot({ path: "/tmp/e2e/shots/theme-dark.png" });
await page.locator("#theme-light").click();
await page.waitForTimeout(200);
assertEqual(await page.evaluate(() => document.documentElement.dataset.theme), "light", "light theme restored");

console.log("\n=== Language VI/EN ===");
await page.locator("#language-en").click();
await page.waitForTimeout(300);
assertEqual(await page.evaluate(() => document.documentElement.lang), "en", "html lang set to en");
assertEqual(await page.locator("#btn-new-table").innerText(), "Add table", "toolbar label translated to English");
assert((await page.locator("#sidebar .panel-header h2").innerText()).includes("Objects"), "sidebar title translated");
assertEqual(await page.evaluate(() => localStorage.getItem("usad_language")), "en", "language persisted");
assert((await page.title()).includes("USaD Database Studio"), "title keeps app name in English mode");
await page.locator("#language-vi").click();
await page.waitForTimeout(300);
assertEqual(await page.locator("#btn-new-table").innerText(), "Thêm bảng", "toolbar label back to Vietnamese");

await checkLogs(logs, "ui");
await context.close();
await browser.close();
console.log("\nUI THEME/LANGUAGE TESTS PASSED");
