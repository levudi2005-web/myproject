import {
  addShape,
  assert,
  assertEqual,
  checkLogs,
  closeAnyModal,
  connectNodes,
  dragNode,
  launch,
  modelSnapshot,
  newPage,
  nodeCenter,
  state
} from "./helpers.mjs";

const browser = await launch();
const { page, logs } = await newPage(browser);
console.log("Scenario: Diagram Studio editing core");

let current = await state(page);
assertEqual(current.nodes, 0, "starts empty");
assertEqual(await page.locator('[data-testid="canvas-empty"]').isVisible(), true, "empty state visible");

await addShape(page, "rect");
await addShape(page, "decision");
current = await state(page);
assertEqual(current.nodes, 2, "two shapes added");
assertEqual(await page.locator('[data-testid="canvas-empty"]').isVisible(), false, "empty state hidden");

const beforeMove = await modelSnapshot(page);
const movedTarget = { x: beforeMove.nodes[1].x + 200, y: beforeMove.nodes[1].y + 60 };
await dragNode(page, 1, 200, 60);
let afterMove = await modelSnapshot(page);
assert(
  Math.abs(afterMove.nodes[1].x - movedTarget.x) <= 30 && Math.abs(afterMove.nodes[1].y - movedTarget.y) <= 30,
  "drag moved node to a nearby position"
);
assertEqual(await page.locator('[data-testid="undo"]').isEnabled(), true, "undo enabled after moving");

await connectNodes(page, 0, 1, "right");
current = await state(page);
assertEqual(current.edges, 1, "drag connect created one edge");
assert(current.selection.some((key) => key.startsWith("edge:")), "new edge is selected");

// Label edit via F2 shortcut
await page.keyboard.press("F2");
await page.waitForSelector('[data-testid="label-editor"]');
await page.locator('[data-testid="label-editor"]').fill("Có hàng?");
await page.keyboard.press("Enter");
await page.waitForTimeout(200);
let edge = (await modelSnapshot(page)).edges[0];
assertEqual(edge.label, "Có hàng?", "edge label edited with F2");
await page.locator('[data-testid="undo"]').click();
await page.waitForTimeout(180);
edge = (await modelSnapshot(page)).edges[0];
assertEqual(edge.label, "", "undo cleared edge label");
await page.locator('[data-testid="redo"]').click();
await page.waitForTimeout(180);
edge = (await modelSnapshot(page)).edges[0];
assertEqual(edge.label, "Có hàng?", "redo restored edge label");

// Inspector edits for edge
await page.locator('#inspector-body [data-field="label"]').fill("Kiểm tra");
await page.waitForTimeout(180);
await page.locator('#inspector-body [data-field="routing"]').selectOption("orthogonal");
await page.waitForTimeout(180);
await page.locator('#inspector-body [data-field="style"]').selectOption("dashed");
await page.waitForTimeout(180);
edge = (await modelSnapshot(page)).edges[0];
assertEqual(edge.label, "Kiểm tra", "edge inspector label updates model");
assertEqual(edge.routing, "orthogonal", "edge routing updates model");
assertEqual(edge.style, "dashed", "edge style updates model");

// Node inspector edits
const first = await nodeCenter(page, 0);
await page.mouse.click(first.x, first.y);
await page.waitForTimeout(160);
await page.locator('#inspector-body [data-field="label"]').fill("Bắt đầu");
await page.waitForTimeout(180);
await page.locator('#inspector-body [data-field="type"]').selectOption("terminator");
await page.waitForTimeout(180);
const xField = page.locator('#inspector-body [data-field="x"]');
await xField.fill("120");
await xField.press("Tab");
await page.waitForTimeout(180);
let node = (await modelSnapshot(page)).nodes[0];
assertEqual(node.label, "Bắt đầu", "node label updates from inspector");
assertEqual(node.type, "terminator", "node type updates from inspector");
assertEqual(node.x, 120, "node x updates from inspector");

// Duplicate via toolbar and keyboard nudge
await page.locator('[data-testid="duplicate-selection"]').click();
await page.waitForTimeout(240);
current = await state(page);
assertEqual(current.nodes, 3, "duplicate created a third node");
const dupX = (await modelSnapshot(page)).nodes[2].x;
await page.keyboard.press("ArrowRight");
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(200);
const nudged = await modelSnapshot(page);
assertEqual(nudged.nodes[2].x, dupX + 2, "arrow keys nudge selected node by 2px");

// Copy/paste selects pasted nodes
await page.keyboard.press("Control+c");
await page.keyboard.press("Control+v");
await page.waitForTimeout(240);
current = await state(page);
assertEqual(current.nodes, 4, "copy/paste added a node");
assert(current.selection.every((key) => key.startsWith("node:")), "pasted nodes are selected");

// Delete selection
await page.keyboard.press("Delete");
await page.waitForTimeout(200);
current = await state(page);
assertEqual(current.nodes, 3, "delete removed pasted node");

// Context menu duplicate + delete
const second = await nodeCenter(page, 1);
await page.mouse.click(second.x, second.y, { button: "right" });
await page.waitForSelector('[data-testid="menu-duplicate"]');
await page.locator('[data-testid="menu-duplicate"]').click();
await page.waitForTimeout(220);
current = await state(page);
assertEqual(current.nodes, 4, "context menu duplicated node");
const third = await nodeCenter(page, 2);
await page.mouse.click(third.x, third.y, { button: "right" });
await page.waitForSelector('[data-testid="menu-delete"]');
await page.locator('[data-testid="menu-delete"]').click();
await page.waitForTimeout(220);
current = await state(page);
assertEqual(current.nodes, 3, "context menu deleted node");

// Escape closes modal and clears selection
await page.locator('[data-testid="open-help"]').click();
await page.waitForSelector("#modal-root .modal");
await page.keyboard.press("Escape");
await page.waitForTimeout(250);
assertEqual(await page.locator("#modal-root .modal-overlay").count(), 0, "Escape closed help dialog");
await closeAnyModal(page);

await checkLogs(logs, "editing");
await browser.close();
console.log("PASS editing");
