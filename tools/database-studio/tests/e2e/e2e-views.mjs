import { readFileSync } from "node:fs";
import { launch, newPage, newProject, applySql, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser);
const sql = readFileSync("/var/www/usad/myproject/tools/database-studio/tests/fixtures/postgres.sql", "utf8");
await newProject(page, { name: "Views project", dialect: "postgres" });
await applySql(page, sql, "postgres");
await page.waitForTimeout(600);
await page.screenshot({ path: "/tmp/e2e/shots/erd-fitted.png" });
const fittedZoom = await page.locator("#status-zoom").innerText();
console.log("  zoom after first import:", fittedZoom);
assert(/Zoom \d+%/.test(fittedZoom), "zoom indicator present");
const zoomValue = Number((fittedZoom.match(/Zoom (\d+)%/) || [])[1]);
assert(zoomValue <= 115 && zoomValue >= 15, "canvas auto-fitted after first import");

console.log("\n=== Views ===");
await page.locator("#view-select").selectOption("mcd");
await page.waitForTimeout(350);
const mcd = await page.evaluate(() => ({
  entities: document.querySelectorAll("#diagram-svg .node-entity").length,
  associations: document.querySelectorAll("#diagram-svg .node-association").length,
  edges: document.querySelectorAll("#diagram-svg .edge").length,
  types: document.querySelectorAll("#diagram-svg .col-type").length,
  modelTables: window.usadStudio.store.model.tables.length,
  notationDisabled: document.querySelector("#notation-select").disabled
}));
console.log("  MCD:", JSON.stringify(mcd));
assertEqual(mcd.entities, 3, "MCD entities (junction hidden)");
assertEqual(mcd.associations, 3, "MCD associations");
assertEqual(mcd.modelTables, 4, "MCD keeps canonical model unchanged");
assertEqual(mcd.types, 0, "MCD hides physical types");
assert(mcd.notationDisabled, "notation selector disabled for conceptual view");
await page.locator("#btn-fit").click();
await page.waitForTimeout(350);
await page.screenshot({ path: "/tmp/e2e/shots/view-mcd.png" });

await page.locator("#view-select").selectOption("mld");
await page.waitForTimeout(300);
const mld = await page.evaluate(() => ({
  nodes: document.querySelectorAll("#diagram-svg .node").length,
  types: document.querySelectorAll("#diagram-svg .col-type").length,
  cardLabels: Array.from(document.querySelectorAll("#diagram-svg .edge-card-label")).map((el) => el.textContent)
}));
console.log("  MLD:", JSON.stringify(mld));
assertEqual(mld.nodes, 4, "MLD shows all relations");
assertEqual(mld.types, 0, "MLD hides physical types");
assert(mld.cardLabels.includes("N") && mld.cardLabels.includes("1"), "MLD uses 1/N notation");
await page.locator("#btn-fit").click();
await page.waitForTimeout(300);
await page.screenshot({ path: "/tmp/e2e/shots/view-mld.png" });

await page.locator("#view-select").selectOption("chen");
await page.waitForTimeout(300);
const chen = await page.evaluate(() => ({
  entities: document.querySelectorAll("#diagram-svg .node-entity").length,
  associations: document.querySelectorAll("#diagram-svg .node-association").length,
  labels: Array.from(document.querySelectorAll("#diagram-svg .edge-card-label")).map((el) => el.textContent)
}));
console.log("  Chen:", JSON.stringify(chen));
assertEqual(chen.entities, 3, "Chen entities");
assertEqual(chen.associations, 3, "Chen relationship diamonds");
assert(chen.labels.length > 0, "Chen cardinality labels present");
await page.locator("#btn-fit").click();
await page.waitForTimeout(300);
await page.screenshot({ path: "/tmp/e2e/shots/view-chen.png" });

await page.locator("#view-select").selectOption("mpd");
await page.waitForTimeout(300);
const mpd = await page.evaluate(() => ({
  nodes: document.querySelectorAll("#diagram-svg .node").length,
  footer: document.querySelector("#diagram-svg .node-footer")?.textContent || "",
  types: document.querySelectorAll("#diagram-svg .col-type").length
}));
console.log("  MPD:", JSON.stringify(mpd));
assertEqual(mpd.nodes, 4, "MPD nodes");
assert(mpd.types > 0, "MPD shows physical types");
assert(mpd.footer.includes("Indexes"), "MPD shows index footer");
await page.locator("#btn-fit").click();
await page.waitForTimeout(300);
await page.screenshot({ path: "/tmp/e2e/shots/view-mpd.png" });

await page.locator("#view-select").selectOption("erd");
await page.waitForTimeout(350);
await checkLogs(logs, "views");
await context.close();
await browser.close();
console.log("\nVIEW TESTS PASSED");
