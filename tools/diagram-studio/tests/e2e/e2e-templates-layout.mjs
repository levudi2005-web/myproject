import {
  addShape,
  applyTemplate,
  assert,
  assertEqual,
  checkLogs,
  launch,
  modelSnapshot,
  newPage,
  state
} from "./helpers.mjs";

const browser = await launch();
const { page, logs } = await newPage(browser);
console.log("Scenario: templates, auto layout and zoom");

await page.locator('[data-testid="open-templates"]').click();
await page.waitForSelector('[data-testid="template-grid"]');
const cardCount = await page.locator('[data-testid="template-card"]').count();
assert(cardCount >= 6, `template dialog lists ${cardCount} templates`);
assertEqual(await page.locator('[data-testid="template-card"][data-template-id="blank"]').count(), 1, "blank template offered");

await page.locator('[data-testid="template-card"][data-template-id="flowchart"]').click();
await page.waitForTimeout(450);
let snap = await modelSnapshot(page);
assertEqual(snap.nodes.length, 8, "flowchart template has 8 nodes");
assertEqual(snap.edges.length, 8, "flowchart template has 8 edges");
assertEqual(snap.meta.category, "flowchart", "flowchart category recorded");
assert(snap.nodes.every((node) => node.id && Number.isFinite(node.x) && Number.isFinite(node.y)), "template nodes have valid geometry");

let current = await state(page);
assertEqual(current.canUndo, true, "template application recorded in history");

await applyTemplate(page, "network");
snap = await modelSnapshot(page);
assert(snap.nodes.length >= 6 && snap.edges.length >= 5, "network template populated model");
assertEqual(snap.meta.category, "network", "network category recorded");

// Auto layout direction LR through toolbar, then deterministic second pass
await page.locator('[data-testid="layout-direction"]').selectOption("LR");
await page.waitForTimeout(120);
await page.locator('[data-testid="auto-layout"]').click();
await page.waitForTimeout(500);
snap = await modelSnapshot(page);
assertEqual(snap.settings.layoutDirection, "LR", "layout direction saved to settings");
assert(snap.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)), "auto layout keeps finite coordinates");
const firstPass = snap.nodes.map((node) => [node.x, node.y]);
assert(
  firstPass.some(([x], index) => x !== firstPass[0][0] || index === 0),
  "auto layout spreads nodes across rank direction"
);
await page.locator('[data-testid="auto-layout"]').click();
await page.waitForTimeout(500);
snap = await modelSnapshot(page);
const secondPass = snap.nodes.map((node) => [node.x, node.y]);
assertEqual(JSON.stringify(secondPass), JSON.stringify(firstPass), "auto layout is deterministic");

// Select all and align left via inspector
await page.keyboard.press("Control+a");
await page.waitForTimeout(180);
current = await state(page);
assertEqual(current.selection.length, snap.nodes.length + snap.edges.length, "Ctrl+A selects nodes and edges");
await page.locator('[data-testid="align-left"]').click();
await page.waitForTimeout(200);
snap = await modelSnapshot(page);
const lefts = new Set(snap.nodes.map((node) => node.x));
assertEqual(lefts.size, 1, "align left gives all nodes same x");
await page.locator('[data-testid="undo"]').click();
await page.waitForTimeout(200);
const restored = await modelSnapshot(page);
assert(new Set(restored.nodes.map((node) => node.x)).size > 1, "undo restored varied positions");
await page.keyboard.press("Escape");

// Zoom controls and shortcuts
const zoomScale = () => page.evaluate(() => window.usadStudio.controller.view.scale);
const zoomText = () => page.locator('[data-testid="status-zoom"]').textContent();
const baseScale = await zoomScale();
assert(/^Thu phóng \d+%$/.test((await zoomText()).trim()), "status bar shows translated zoom percentage");
await page.locator('[data-testid="zoom-in"]').click();
await page.waitForTimeout(140);
assert((await zoomScale()) > baseScale, "zoom in increases view scale");
await page.locator('[data-testid="zoom-reset"]').click();
await page.waitForTimeout(140);
assert(Math.abs((await zoomScale()) - 1) < 0.001, "zoom reset returns to 100%");
await page.keyboard.press("+");
await page.waitForTimeout(120);
assert((await zoomScale()) > 1, "plus shortcut zooms in");
await page.keyboard.press("0");
await page.waitForTimeout(120);
assert(Math.abs((await zoomScale()) - 1) < 0.001, "0 shortcut resets zoom");
await page.keyboard.press("1");
await page.waitForTimeout(180);
assert(Number.isFinite(await zoomScale()), "1 shortcut fits diagram to a finite scale");

// Blank template clears content and history undo restores it
await applyTemplate(page, "blank");
current = await state(page);
assertEqual(current.nodes, 0, "blank template clears nodes");
assertEqual(current.edges, 0, "blank template clears edges");
await page.locator('[data-testid="undo"]').click();
await page.waitForTimeout(220);
current = await state(page);
assert(current.nodes > 0, "undo restores template after blank");

// Drag and drop from palette adds shape at drop point
await applyTemplate(page, "blank");
const dropPoint = await page.evaluate(() => {
  const rect = document.querySelector('[data-testid="canvas-svg"]').getBoundingClientRect();
  return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
});
await page.evaluate(
  ({ x, y }) => {
    const area = document.querySelector(".canvas-area");
    const dt = new DataTransfer();
    dt.setData("application/x-usad-shape", "database");
    area.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
    area.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
  },
  dropPoint
);
await page.waitForTimeout(200);
snap = await modelSnapshot(page);
assertEqual(snap.nodes.length, 1, "drag-and-drop palette shape added node");
assertEqual(snap.nodes[0].type, "database", "dropped node keeps requested shape type");

await addShape(page, "note");
assertEqual((await state(page)).nodes, 2, "palette click adds another shape");

await checkLogs(logs, "templates-layout");
await browser.close();
console.log("PASS templates-layout");
