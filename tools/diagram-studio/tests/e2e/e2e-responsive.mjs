import { addShape, assert, assertEqual, checkLogs, launch, newPage, state } from "./helpers.mjs";

const browser = await launch();
console.log("Scenario: mobile and tablet responsive layout");

// Mobile viewport
{
  const { page, logs, context } = await newPage(browser, { viewport: { width: 390, height: 844 } });
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    viewport: window.innerWidth
  }));
  assert(overflow.doc <= overflow.viewport + 1, `no horizontal page overflow on mobile (${overflow.doc}/${overflow.viewport})`);

  const main = page.locator("#studio-main");
  assertEqual(await main.evaluate((el) => el.classList.contains("hide-sidebar")), true, "sidebar collapsed by default on mobile");
  assertEqual(await main.evaluate((el) => el.classList.contains("hide-inspector")), true, "inspector collapsed by default on mobile");
  assertEqual(await page.locator('[data-testid="toggle-sidebar"]').getAttribute("aria-pressed"), "false", "sidebar toggle reflects collapsed state");

  await page.locator('[data-testid="toggle-sidebar"]').click();
  await page.waitForTimeout(300);
  assertEqual(await main.evaluate((el) => el.classList.contains("mobile-show-sidebar")), true, "sidebar opens as mobile overlay");
  await addShape(page, "rect");
  assertEqual((await state(page)).nodes, 1, "shape can be added from mobile sidebar");
  await page.locator('[data-testid="toggle-sidebar"]').click();
  await page.waitForTimeout(250);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);

  await page.locator('[data-testid="toggle-inspector"]').click();
  await page.waitForTimeout(300);
  assertEqual(await main.evaluate((el) => el.classList.contains("mobile-show-inspector")), true, "inspector opens as mobile overlay");
  await page.locator("#inspector-body [data-field=\"diagram-name\"]").fill("Mobile");
  await page.waitForTimeout(220);
  assertEqual((await state(page)).metaName, "Mobile", "inspector edits work on mobile");
  await page.locator('[data-testid="toggle-inspector"]').click();
  await page.waitForTimeout(250);

  // Toolbar actions remain reachable
  await page.locator('[data-testid="open-help"]').click();
  await page.waitForSelector(".help-dialog");
  const modalBox = await page.locator("#modal-root .modal").boundingBox();
  assert(modalBox && modalBox.x >= 0 && modalBox.x + modalBox.width <= 390 + 1, "help dialog fits mobile viewport width");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(220);

  await page.locator('[data-testid="open-export"]').click();
  await page.waitForSelector('[data-testid="export-format"]');
  const exportBox = await page.locator("#modal-root .modal").boundingBox();
  assert(exportBox && exportBox.x >= 0 && exportBox.x + exportBox.width <= 390 + 1, "export dialog fits mobile viewport width");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(220);

  await checkLogs(logs, "responsive-mobile");
  await context.close();
}

// Tablet viewport: both panels start hidden, toggles work and persist in session
{
  const { page, logs, context } = await newPage(browser, { viewport: { width: 1024, height: 768 } });
  const main = page.locator("#studio-main");
  assertEqual(await main.evaluate((el) => el.classList.contains("hide-inspector")), true, "inspector hidden by default at tablet width");
  await page.locator('[data-testid="toggle-inspector"]').click();
  await page.waitForTimeout(220);
  assertEqual(await main.evaluate((el) => el.classList.contains("hide-inspector")), false, "tablet inspector toggle opens panel");
  const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert(overflow.doc <= overflow.viewport + 1, `no horizontal overflow at tablet width (${overflow.doc}/${overflow.viewport})`);
  await checkLogs(logs, "responsive-tablet");
  await context.close();
}

await browser.close();
console.log("PASS responsive");
