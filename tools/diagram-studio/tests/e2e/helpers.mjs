import { chromium } from "playwright";

export const APP_URL =
  process.env.DIAGRAM_URL || "https://usad.duckdns.org/tools/diagram-studio/index.html";

export async function launch() {
  return chromium.launch({ headless: true });
}

export async function newPage(browser, options = {}) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: options.viewport || { width: 1440, height: 900 },
    acceptDownloads: true
  });
  if (options.initScript) await context.addInitScript(options.initScript);
  const page = await context.newPage();
  const logs = { errors: [], warnings: [], pageErrors: [], failed: [] };
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") logs.errors.push(text);
    if (message.type() === "warning") logs.warnings.push(text);
  });
  page.on("pageerror", (error) => logs.pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) logs.failed.push(`${response.status()} ${response.url()}`);
  });
  page.on("requestfailed", (request) => logs.failed.push(`FAIL ${request.url()} ${request.failure()?.errorText}`));
  await page.goto(options.url || APP_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
  await waitReady(page);
  return { context, page, logs };
}

export async function waitReady(page) {
  await page.waitForFunction(
    () => document.documentElement.dataset.studioReady === "1" && Boolean(window.usadStudio),
    { timeout: 20000 }
  );
  await page.waitForTimeout(350);
}

export async function state(page) {
  return page.evaluate(() => {
    const s = window.usadStudio;
    return {
      nodes: s.store.model.nodes.length,
      edges: s.store.model.edges.length,
      selection: [...s.store.selection],
      project: s.projects.current?.name || null,
      projectId: s.projects.current?.id || null,
      metaName: s.store.model.meta?.name || "",
      settings: { ...s.store.model.settings },
      canUndo: s.store.history.canUndo(),
      canRedo: s.store.history.canRedo(),
      saveState: s.projects.dirty ? "dirty" : document.getElementById("status-save")?.dataset.state,
      backend: document.getElementById("status-backend")?.textContent || "",
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme
    };
  });
}

export async function modelSnapshot(page) {
  return page.evaluate(() => JSON.parse(JSON.stringify(window.usadStudio.store.model)));
}

export async function nodeCenter(page, index) {
  return page.evaluate((i) => {
    const s = window.usadStudio;
    const node = s.store.model.nodes[i];
    if (!node) throw new Error(`node ${i} missing`);
    const p = s.controller.worldToScreenPoint(node.x + node.w / 2, node.y + node.h / 2);
    const rect = s.controller.svg.getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, index);
}

export async function addShape(page, type = "rect") {
  await page.locator(`[data-testid="shape-${type}"]`).click();
  await page.waitForTimeout(140);
}

export async function dragNode(page, index, dx, dy) {
  const point = await nodeCenter(page, index);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(220);
}

export async function connectNodes(page, fromIndex, toIndex, side = "right") {
  const source = await nodeCenter(page, fromIndex);
  await page.mouse.click(source.x, source.y);
  await page.waitForTimeout(140);
  const handle = await page.locator(`.connect-handle[data-connect="${side}"]`).boundingBox();
  if (!handle) throw new Error(`connect handle ${side} missing`);
  const target = await nodeCenter(page, toIndex);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(240);
}

export async function applyTemplate(page, templateId) {
  await page.locator('[data-testid="open-templates"]').click();
  await page.waitForSelector('[data-testid="template-grid"]');
  await page.locator(`[data-testid="template-card"][data-template-id="${templateId}"]`).click();
  await page.waitForTimeout(420);
}

export async function exportFormat(page, format, configure = null) {
  await page.locator('[data-testid="open-export"]').click();
  await page.waitForSelector('[data-testid="export-format"]');
  await page.locator('[data-testid="export-format"]').selectOption(format);
  if (configure) await configure(page);
  const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
  await page.locator('[data-testid="export-submit"]').click();
  const download = await downloadPromise;
  await page.waitForTimeout(300);
  return { download, path: await download.path(), filename: download.suggestedFilename() };
}

export async function importFile(page, filePath) {
  await page.locator('[data-testid="open-import"]').click();
  await page.waitForSelector('[data-testid="import-file"]');
  await page.locator('[data-testid="import-file"]').setInputFiles(filePath);
  await page.locator('[data-testid="import-submit"]').click();
  await page.waitForTimeout(450);
}

export async function closeAnyModal(page) {
  const overlay = page.locator("#modal-root .modal-overlay");
  if (await overlay.count()) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(220);
  }
}

export function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  console.log(`  ok - ${message}`);
}

export function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`ASSERT FAILED: ${label} expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
  }
  console.log(`  ok - ${label} = ${JSON.stringify(actual)}`);
}

export async function checkLogs(logs, label, allowWarnings = false) {
  const missingI18n = logs.warnings.filter((text) => text.includes("[i18n] missing key"));
  const unexpectedWarnings = allowWarnings ? [] : logs.warnings;
  assertEqual(missingI18n.length, 0, `${label}: no missing i18n keys`);
  if (logs.errors.length || logs.pageErrors.length || logs.failed.length || unexpectedWarnings.length) {
    throw new Error(`ASSERT FAILED: ${label} console/network errors:\n${JSON.stringify(logs, null, 2)}`);
  }
  console.log(`  ok - ${label}: console/network clean`);
}
