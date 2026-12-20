import { readFileSync } from "node:fs";
import { launch, newPage, state, newProject, applySql, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser);
const sql = readFileSync("/var/www/usad/myproject/tools/database-studio/tests/fixtures/postgres.sql", "utf8");
await newProject(page, { name: "Layout project", dialect: "postgres" });
await applySql(page, sql, "postgres");
await page.waitForTimeout(600);

console.log("=== Auto layout (ELK) ===");
const before = await state(page);
await page.locator("#layout-direction").selectOption("DOWN");
await page.waitForTimeout(150);
await page.locator("#btn-auto-layout").click();
await page.waitForFunction(
  () => Array.from(document.querySelectorAll(".toast-message")).some((el) => el.textContent.includes("ELK")),
  { timeout: 30000 }
);
await page.waitForTimeout(700);
const toasts = await page.locator(".toast-message").allInnerTexts();
console.log("  toasts:", JSON.stringify(toasts));
const after = await state(page);
const moved = Object.keys(after.positions).some(
  (id) => before.positions[id] && (before.positions[id].x !== after.positions[id].x || before.positions[id].y !== after.positions[id].y)
);
assert(moved, "positions changed after ELK layout");
const bad = await page.evaluate(() =>
  Array.from(document.querySelectorAll("#diagram-svg .node, #diagram-svg .edge-line")).filter((el) => {
    const value = el.getAttribute("transform") || el.getAttribute("d") || "";
    return value.includes("NaN") || value.includes("undefined");
  }).length
);
assertEqual(bad, 0, "no NaN after layout");
await page.waitForTimeout(500);
await page.screenshot({ path: "/tmp/e2e/shots/layout-elk.png" });

console.log("\n=== Zoom / pan / fit ===");
const zoomBefore = await page.evaluate(() => window.usadStudio.controller.transform.k);
await page.locator("#btn-zoom-in").click();
await page.waitForTimeout(200);
const zoomAfterIn = await page.evaluate(() => window.usadStudio.controller.transform.k);
assert(zoomAfterIn > zoomBefore, "zoom in increases scale");
await page.locator("#btn-zoom-out").click();
await page.waitForTimeout(200);
const zoomAfterOut = await page.evaluate(() => window.usadStudio.controller.transform.k);
assert(zoomAfterOut < zoomAfterIn, "zoom out decreases scale");
const zoomWheelBefore = await page.evaluate(() => window.usadStudio.controller.transform.k);
const svgBox = await page.locator("#diagram-svg").boundingBox();
await page.mouse.move(svgBox.x + svgBox.width / 2, svgBox.y + svgBox.height / 2);
await page.mouse.wheel(0, -240);
await page.waitForTimeout(250);
const zoomWheelAfter = await page.evaluate(() => window.usadStudio.controller.transform.k);
assert(zoomWheelAfter > zoomWheelBefore, "wheel zoom increases scale");
await page.locator("#btn-fit").click();
await page.waitForTimeout(250);
const fitText = await page.locator("#status-zoom").innerText();
assert(/Zoom \d+%/.test(fitText), "fit updates zoom indicator");
const panBefore = await page.evaluate(() => ({ ...window.usadStudio.controller.transform }));
await page.mouse.move(svgBox.x + 40, svgBox.y + svgBox.height - 70);
await page.mouse.down({ button: "middle" });
await page.mouse.move(svgBox.x + 170, svgBox.y + svgBox.height - 140, { steps: 6 });
await page.mouse.up({ button: "middle" });
await page.waitForTimeout(300);
const panAfter = await page.evaluate(() => ({ ...window.usadStudio.controller.transform }));
console.log("  pan:", JSON.stringify(panBefore), "->", JSON.stringify(panAfter));
assert(panAfter.x !== panBefore.x || panAfter.y !== panBefore.y, "middle-mouse pan changes transform");

console.log("\n=== Splitter resize / panel toggles ===");
const sidebarBefore = await page.evaluate(() => document.querySelector("#sidebar").getBoundingClientRect().width);
const splitter = await page.locator("#splitter-sidebar").boundingBox();
await page.mouse.move(splitter.x + 2, splitter.y + 200);
await page.mouse.down();
await page.mouse.move(splitter.x + 60, splitter.y + 200, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(250);
const sidebarAfter = await page.evaluate(() => document.querySelector("#sidebar").getBoundingClientRect().width);
console.log("  sidebar width:", sidebarBefore, "->", sidebarAfter);
assert(sidebarAfter > sidebarBefore + 20, "splitter drag resizes sidebar");
await page.locator("#btn-toggle-sql").click();
await page.waitForTimeout(200);
assert(!(await page.locator("#sql-panel").isVisible()), "toggle hides SQL panel");
await page.locator("#btn-toggle-sql").click();
await page.waitForTimeout(200);
assert(await page.locator("#sql-panel").isVisible(), "toggle shows SQL panel again");
const canvasWidthAfterToggle = await page.evaluate(() => document.querySelector("#diagram-svg").clientWidth);
console.log("  canvas width with panels:", canvasWidthAfterToggle);

await page.locator("#btn-zoom-selection").click();
await page.waitForTimeout(200);
await page.locator(".node").first().click({ position: { x: 30, y: 12 } });
await page.waitForTimeout(250);
await page.locator("#btn-zoom-selection").click();
await page.waitForTimeout(300);
const zoomedSelection = await page.evaluate(() => window.usadStudio.controller.transform.k);
assert(zoomedSelection > 0.2, "zoom to selection keeps valid transform");

await checkLogs(logs, "layout");
await context.close();
await browser.close();
console.log("\nLAYOUT / ZOOM / PAN TESTS PASSED");
