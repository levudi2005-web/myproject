import { readFileSync } from "node:fs";
import { launch, newPage, newProject, applySql, assert, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser, { viewport: { width: 1920, height: 1080 } });
await newProject(page, { name: "Responsive project", dialect: "postgres" });
await applySql(page, readFileSync("/var/www/usad/myproject/tools/database-studio/tests/fixtures/postgres.sql", "utf8"), "postgres");
await page.waitForTimeout(500);

console.log("=== Responsive breakpoints ===");
const viewports = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 }
];
for (const viewport of viewports) {
  await page.setViewportSize(viewport);
  await page.waitForTimeout(400);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    canvasWidth: document.querySelector("#diagram-svg").clientWidth,
    canvasHeight: document.querySelector("#diagram-svg").clientHeight
  }));
  console.log(`  ${viewport.width}x${viewport.height}:`, JSON.stringify(metrics));
  assert(metrics.scrollWidth <= metrics.innerWidth + 2, `${viewport.width}x${viewport.height} has no horizontal page overflow`);
  assert(metrics.canvasWidth > 200 && metrics.canvasHeight > 150, `${viewport.width}x${viewport.height} canvas has usable size`);
  await page.screenshot({ path: `/tmp/e2e/shots/responsive-${viewport.width}x${viewport.height}.png` });
}

console.log("\n=== Mobile tabs (390x844) ===");
assert(await page.locator(".mobile-tabs").isVisible(), "mobile tab bar visible at 390px");
assert(await page.locator("#canvas-area").isVisible(), "canvas visible by default on mobile");
assert(!(await page.locator("#sql-panel").isVisible()), "SQL panel hidden by default on mobile");
await page.locator('[data-testid="mobile-tab-sql"]').click();
await page.waitForTimeout(300);
assert(await page.locator("#sql-panel").isVisible(), "mobile SQL tab shows SQL panel");
assert(!(await page.locator("#canvas-area").isVisible()), "canvas hidden while SQL tab active");
await page.locator('[data-testid="mobile-tab-objects"]').click();
await page.waitForTimeout(250);
assert(await page.locator("#sidebar").isVisible(), "mobile Objects tab shows sidebar");
await page.locator('[data-testid="mobile-tab-inspector"]').click();
await page.waitForTimeout(250);
assert(await page.locator("#inspector-panel").isVisible(), "mobile Inspector tab shows inspector");
await page.locator('[data-testid="mobile-tab-canvas"]').click();
await page.waitForTimeout(250);
assert(await page.locator("#canvas-area").isVisible(), "mobile canvas tab restores canvas");
await page.screenshot({ path: "/tmp/e2e/shots/mobile-canvas.png" });

await page.setViewportSize({ width: 1366, height: 768 });
await page.waitForTimeout(400);
assert(await page.locator("#sidebar").isVisible(), "desktop sidebar visible");
assert(await page.locator("#sql-panel").isVisible(), "desktop SQL panel visible");
assert(await page.locator("#inspector-panel").isVisible(), "desktop inspector visible");
assert(!(await page.locator(".mobile-tabs").isVisible()), "mobile tab bar hidden on desktop");

await checkLogs(logs, "responsive");
await context.close();
await browser.close();
console.log("\nRESPONSIVE TESTS PASSED");
