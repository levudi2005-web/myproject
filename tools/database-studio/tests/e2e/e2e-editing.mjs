import { launch, newPage, state, newProject, assert, assertEqual, checkLogs } from "./helpers.mjs";

const browser = await launch();
const { context, page, logs } = await newPage(browser);
await newProject(page, { name: "Editing project", dialect: "postgres" });

const model = () => page.evaluate(() => JSON.parse(JSON.stringify(window.usadStudio.store.model)));
const ids = async () => page.evaluate(() => {
  const store = window.usadStudio.store;
  return {
    tables: Object.fromEntries(store.model.tables.map((t) => [t.name, t.id])),
    relations: store.model.relations.map((r) => ({ id: r.id, fromTable: r.fromTable, toTable: r.toTable }))
  };
});

console.log("=== Add table + edit table/column via inspector ===");
await page.locator("#btn-new-table").click();
await page.waitForTimeout(250);
assertEqual((await state(page)).tables, 1, "new table via toolbar");
await page.locator('[data-testid="table-name"]').fill("customers");
await page.locator('[data-testid="table-name"]').press("Enter");
await page.waitForTimeout(300);
assertEqual((await model()).tables[0].name, "customers", "table renamed via inspector");
assert((await page.locator("#sql-editor").inputValue()).includes('"customers"'), "SQL regenerated after table rename");

await page.locator('[data-testid="add-column"]').click();
await page.waitForTimeout(300);
assertEqual((await model()).tables[0].columns.length, 2, "column added via inspector");
await page.locator('[data-testid="column-name"]').fill("email");
await page.locator('[data-testid="column-name"]').press("Enter");
await page.waitForTimeout(300);
await page.locator('[data-testid="column-type"]').selectOption("VARCHAR");
await page.waitForTimeout(250);
const lengthInput = page.locator("#inspector-body .form-grid-3 input").nth(0);
await lengthInput.fill("120");
await lengthInput.press("Tab");
await page.waitForTimeout(250);
await page.locator('[data-testid="column-nullable"]').click();
await page.waitForTimeout(250);
await page.locator('[data-testid="column-unique"]').click();
await page.waitForTimeout(300);
const emailColumn = (await model()).tables[0].columns.find((column) => column.name === "email");
assert(Boolean(emailColumn), "column renamed via inspector");
assertEqual(emailColumn.type, "VARCHAR", "column type changed");
assertEqual(emailColumn.length, 120, "column length changed");
assertEqual(emailColumn.nullable, false, "column nullable toggled off");
assertEqual(emailColumn.unique, true, "column unique toggled on");
assert((await page.locator("#sql-editor").inputValue()).includes('"email" VARCHAR(120) NOT NULL UNIQUE'), "SQL regenerated with column changes");

console.log("\n=== Add relation via dialog ===");
await page.locator("#btn-new-table").click();
await page.waitForTimeout(250);
await page.locator('[data-testid="table-name"]').fill("orders");
await page.locator('[data-testid="table-name"]').press("Enter");
await page.waitForTimeout(250);
await page.locator('[data-testid="add-column"]').click();
await page.waitForTimeout(250);
await page.locator('[data-testid="column-name"]').fill("customer_id");
await page.locator('[data-testid="column-name"]').press("Enter");
await page.waitForTimeout(300);
await page.locator("#btn-add-relation").click();
await page.waitForSelector(".modal");
const tableIds = (await ids()).tables;
const modalSelects = page.locator(".modal select");
await modalSelects.nth(0).selectOption(tableIds.orders);
await page.waitForTimeout(200);
await modalSelects.nth(2).selectOption(tableIds.customers);
await page.waitForTimeout(200);
const fromOptions = await modalSelects.nth(1).locator("option").evaluateAll((options) => options.map((option) => ({ value: option.value, text: option.textContent })));
const customerOption = fromOptions.find((option) => option.text.includes("customer_id"));
await modalSelects.nth(1).selectOption(customerOption.value);
await page.locator('[data-testid="relation-submit"]').click();
await page.waitForTimeout(500);
let info = await state(page);
console.log("  relations after dialog:", info.relations, "toasts:", await page.locator(".toast-message").allInnerTexts());
assertEqual(info.relations, 1, "relation created via dialog");
assertEqual(await page.locator("#diagram-svg .edge").count(), 1, "edge rendered");
assert((await page.locator("#sql-editor").inputValue()).includes("FOREIGN KEY"), "SQL includes FOREIGN KEY");

console.log("\n=== Connect by dragging column handle ===");
await page.locator("#btn-new-table").click();
await page.waitForTimeout(250);
await page.locator('[data-testid="table-name"]').fill("payments");
await page.locator('[data-testid="table-name"]').press("Enter");
await page.waitForTimeout(350);
const tableIds2 = (await ids()).tables;
const handleBox = await page.locator(`.node[data-table-id="${tableIds2.payments}"] .connect-handle`).first().boundingBox();
const targetBox = await page.locator(`.node[data-table-id="${tableIds2.customers}"]`).boundingBox();
assert(handleBox && targetBox, "connect handle and target node visible");
await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
await page.mouse.down();
await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 16, { steps: 10 });
await page.waitForTimeout(150);
await page.mouse.up();
await page.waitForTimeout(400);
if (await page.locator(".modal").count()) {
  console.log("  confirm dialog:", await page.locator(".modal-title").innerText(), "|", await page.locator(".dialog-message").innerText());
  await page.locator(".modal-footer .button-primary").click();
  await page.waitForTimeout(500);
}
info = await state(page);
const payments = (await model()).tables.find((table) => table.name === "payments");
console.log("  payments columns:", payments.columns.map((column) => column.name).join(", "), "| relations:", info.relations);
console.log("  toasts:", JSON.stringify(await page.locator(".toast-message").allInnerTexts()));
assertEqual(info.relations, 2, "relation created by drag-connect");
assert(payments.columns.some((column) => column.name === "customer_id"), "FK column auto-created (payments.customer_id)");

console.log("\n=== Undo / Redo ===");
await page.locator("#btn-undo").click();
await page.waitForTimeout(350);
info = await state(page);
assertEqual(info.relations, 1, "undo removes drag-created relation");
const paymentsAfterUndo = (await model()).tables.find((table) => table.name === "payments");
assertEqual(paymentsAfterUndo.columns.length, 1, "undo also removes auto-created FK column");
await page.locator("#btn-redo").click();
await page.waitForTimeout(350);
assertEqual((await state(page)).relations, 2, "redo restores relation");
assertEqual(await page.locator("#diagram-svg .edge").count(), 2, "edges re-rendered after redo");

console.log("\n=== Drag table ===");
const beforeDrag = await state(page);
const customersNode = page.locator(`.node[data-table-id="${tableIds2.customers}"]`);
const nodeBox = await customersNode.boundingBox();
await page.mouse.move(nodeBox.x + 60, nodeBox.y + 16);
await page.mouse.down();
await page.mouse.move(nodeBox.x + 140, nodeBox.y + 86, { steps: 8 });
await page.waitForTimeout(150);
await page.mouse.up();
await page.waitForTimeout(500);
const afterDrag = await state(page);
const posBefore = beforeDrag.positions[tableIds2.customers];
const posAfter = afterDrag.positions[tableIds2.customers];
console.log("  position:", JSON.stringify(posBefore), "->", JSON.stringify(posAfter));
assert(posAfter.x !== posBefore.x || posAfter.y !== posBefore.y, "drag moves the table position");
await page.locator("#btn-undo").click();
await page.waitForTimeout(350);
const afterUndoMove = await state(page);
assertEqual(JSON.stringify(afterUndoMove.positions[tableIds2.customers]), JSON.stringify(posBefore), "undo restores table position");
await page.locator("#btn-redo").click();
await page.waitForTimeout(300);

console.log("\n=== Duplicate + delete table ===");
await page.locator(`.node[data-table-id="${tableIds2.customers}"]`).click({ position: { x: 40, y: 12 } });
await page.waitForTimeout(250);
await page.keyboard.press("Control+d");
await page.waitForTimeout(400);
assertEqual((await state(page)).tables, 4, "Ctrl+D duplicates selected table");
assert((await state(page)).tableNames.includes("customers_copy"), "duplicated table name");
await page.locator("#inspector-body .button-danger", { hasText: /Xóa bảng|Delete table/ }).first().click();
await page.waitForSelector(".modal");
await page.locator(".modal-footer .button-danger").click();
await page.waitForTimeout(400);
assertEqual((await state(page)).tables, 3, "table deleted after confirmation");

console.log("\n=== SQL dirty conflict + regenerate ===");
await page.locator("#sql-editor").fill("-- my custom sql\nSELECT 1;\n");
await page.waitForTimeout(200);
assertEqual((await state(page)).sqlDirty, true, "manual SQL marked dirty");
await page.locator("#btn-new-table").click();
await page.waitForTimeout(400);
const conflictText = await page.locator("#sql-editor").inputValue();
console.log("  toasts:", JSON.stringify(await page.locator(".toast-message").allInnerTexts()));
assert(conflictText.includes("SELECT 1"), "manual SQL is not overwritten while dirty");
assert((await state(page)).sqlDirty, "SQL remains dirty after canvas change");
await page.locator("#btn-regenerate").click();
await page.waitForSelector(".modal");
await page.locator(".modal-footer .button-primary").click();
await page.waitForTimeout(500);
assertEqual((await state(page)).sqlDirty, false, "regenerate resets SQL dirty flag after confirmation");
assert((await page.locator("#sql-editor").inputValue()).includes("CREATE TABLE"), "SQL regenerated from model");

await checkLogs(logs, "editing");
await context.close();
await browser.close();
console.log("\nEDITING TESTS PASSED");
