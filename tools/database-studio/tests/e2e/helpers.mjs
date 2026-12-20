import { chromium } from "playwright";

export async function launch() {
  const browser = await chromium.launch({ headless: true });
  return browser;
}

export async function newPage(browser, options = {}) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: options.viewport || { width: 1440, height: 900 },
    acceptDownloads: true
  });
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
  await page.goto("https://usad.duckdns.org/tools/database-studio/", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => window.usadStudio && document.querySelector("#status-counts")?.textContent?.length > 0, { timeout: 20000 });
  await page.waitForTimeout(400);
  return { context, page, logs };
}

export async function state(page) {
  return page.evaluate(() => {
    const store = window.usadStudio.store;
    return {
      tables: store.model.tables.length,
      columns: store.model.tables.reduce((sum, table) => sum + table.columns.length, 0),
      relations: store.model.relations.length,
      dialect: store.model.dialect,
      view: store.view,
      sqlDirty: store.sqlDirty,
      project: store.project?.name,
      projectId: store.project?.id,
      saveState: store.saveState,
      diagnostics: (store.diagnostics || []).map((item) => ({ severity: item.severity, code: item.code, line: item.line })),
      stats: store.parseStats,
      issues: (store.issues || []).length,
      tableNames: store.model.tables.map((table) => table.name),
      positions: store.model.positions
    };
  });
}

export async function newProject(page, { name = "Test project", dialect = "postgres" } = {}) {
  await page.evaluate(async ({ name, dialect }) => {
    await window.usadStudio.store.createProject({ name, dialect, activate: true });
  }, { name, dialect });
  await page.waitForTimeout(150);
}

export async function applySql(page, sql, dialect) {
  await page.locator("#sql-dialect").selectOption(dialect);
  await page.locator("#sql-editor").fill(sql);
  const before = await page.evaluate(() => window.usadStudio.store.parseStats);
  await page.locator("#btn-apply-sql").click();
  await page.waitForFunction(
    (previous) => {
      const store = window.usadStudio.store;
      return store.parseStats && store.parseStats !== previous;
    },
    before,
    { timeout: 20000 }
  );
  await page.waitForTimeout(250);
}

export function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERT FAILED: ${message}`);
  }
  console.log(`  ok - ${message}`);
}

export function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`ASSERT FAILED: ${label} expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
  }
  console.log(`  ok - ${label} = ${JSON.stringify(actual)}`);
}

export async function checkLogs(logs, label) {
  const missingI18n = logs.warnings.filter((text) => text.includes("[i18n] missing key"));
  if (logs.errors.length || logs.pageErrors.length || logs.failed.length || missingI18n.length) {
    console.log(`\n[${label}] LOG PROBLEMS:`);
    if (logs.errors.length) console.log("  console errors:", JSON.stringify(logs.errors, null, 1));
    if (logs.pageErrors.length) console.log("  page errors:", JSON.stringify(logs.pageErrors, null, 1));
    if (logs.failed.length) console.log("  failed requests:", JSON.stringify(logs.failed, null, 1));
    if (missingI18n.length) console.log("  missing i18n:", JSON.stringify([...new Set(missingI18n)], null, 1));
    throw new Error(`Log problems in ${label}`);
  }
  console.log(`  ok - no console/page/network errors (${label})`);
}
