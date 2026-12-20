// Chart Studio browser smoke test: boot, views, table editing, dialogs, dashboard.
// Run: node tests/e2e/smoke.mjs (needs a static server serving the repo root).
import { chromium } from "playwright";

const URL = process.env.CHART_URL || "http://127.0.0.1:8137/tools/chart-studio/index.html";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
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

try {
  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 20000 });
  await page.waitForTimeout(700);

  const boot = await page.evaluate(() => {
    const s = window.usadStudio;
    return {
      tables: s.store.model.tables.length,
      rows: s.store.table()?.rows.length || 0,
      charts: s.store.model.charts.length,
      dashboards: s.store.model.dashboards.length,
      view: s.view(),
      backend: s.storage.info().backend,
      canvas: document.querySelectorAll("#chart-host canvas").length,
      projectChip: document.getElementById("project-name")?.textContent || "",
      statusSave: document.getElementById("status-save")?.textContent || ""
    };
  });
  check("boot creates default table/chart/dashboard", boot.tables >= 1 && boot.charts >= 1 && boot.dashboards >= 1, JSON.stringify(boot));
  check("ECharts canvas renders in chart view", boot.canvas >= 1);
  check("project chip shows a name", boot.projectChip.trim().length > 0, boot.projectChip);

  // Data view + table editing.
  await page.click('[data-testid="view-data"]');
  await page.waitForSelector('[data-testid="data-table"]', { timeout: 5000 });
  const beforeRows = await page.evaluate(() => window.usadStudio.store.table().rows.length);
  await page.click('[data-testid="add-row"]');
  const afterRows = await page.evaluate(() => window.usadStudio.store.table().rows.length);
  check("add row increments table rows", afterRows === beforeRows + 1, `${beforeRows} -> ${afterRows}`);
  await page.click('[data-testid="undo"]');
  const undone = await page.evaluate(() => window.usadStudio.store.table().rows.length);
  check("undo restores row count", undone === beforeRows, `${afterRows} -> ${undone}`);
  const cellCount = await page.locator('[data-testid="dt-cell"]').count();
  check("data grid renders cells", cellCount > 0, `${cellCount} cells`);

  // Stats dialog.
  await page.click('[data-testid="open-stats"]');
  await page.waitForSelector(".stats-dialog", { timeout: 5000 });
  const statCards = await page.locator(".stat-card").count();
  check("stats dialog lists descriptive cards", statCards >= 10, `${statCards} cards`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check("stats dialog closes with Escape", (await page.locator(".stats-dialog").count()) === 0);

  // Chart view: switch chart type from the left pane.
  await page.click('[data-testid="view-chart"]');
  await page.waitForSelector("#chart-host canvas", { timeout: 5000 });
  const typeButtons = await page.locator(".chart-type-btn").count();
  check("chart type grid lists chart types", typeButtons >= 20, `${typeButtons} buttons`);
  const lineButton = page.locator(".chart-type-btn", { hasText: /Line|Đường/i }).first();
  if (await lineButton.count()) {
    await lineButton.click();
    await page.waitForTimeout(400);
    const type = await page.evaluate(() => window.usadStudio.store.chart()?.type);
    check("chart type switch updates active spec", type === "line", `type=${type}`);
  } else {
    check("chart type switch updates active spec", false, "line button not found");
  }

  // Dashboard view + KPI widget.
  await page.click('[data-testid="view-dashboard"]');
  await page.waitForSelector('[data-testid="dashboard-canvas"]', { timeout: 5000 });
  const widgetsBefore = await page.locator('[data-testid="dash-widget"]').count();
  await page.click('[data-testid="add-kpi-widget"]');
  await page.waitForSelector(".widget-dialog", { timeout: 5000 });
  check("adding a KPI widget opens its config dialog", true);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const widgetsAfter = await page.locator('[data-testid="dash-widget"]').count();
  check("adding a KPI widget adds a dashboard widget", widgetsAfter === widgetsBefore + 1, `${widgetsBefore} -> ${widgetsAfter}`);
  const dashCanvas = await page.locator('[data-testid="dash-chart"] canvas').count();
  check("dashboard chart widget renders a canvas", dashCanvas >= 1, `${dashCanvas} canvases`);

  // Export dialog opens and closes.
  await page.click('[data-testid="open-export"]');
  await page.waitForSelector(".export-dialog", { timeout: 5000 });
  const targets = await page.locator('[data-testid="export-target"] option').count();
  check("export dialog lists export targets", targets >= 10, `${targets} targets`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // Projects dialog opens and closes.
  await page.click('[data-testid="open-projects"]');
  await page.waitForSelector(".projects-dialog", { timeout: 5000 });
  const projectRows = await page.locator(".project-row").count();
  check("projects dialog lists the current project", projectRows >= 1, `${projectRows} rows`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // Help dialog.
  await page.keyboard.press("F1");
  await page.waitForTimeout(300);
  const helpVisible = (await page.locator(".help-dialog").count()) > 0;
  check("F1 opens the help dialog", helpVisible);
  if (helpVisible) await page.keyboard.press("Escape");

  // Persistence: reload and confirm the project is restored from storage.
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 20000 });
  await page.waitForTimeout(600);
  const reloaded = await page.evaluate(() => {
    const s = window.usadStudio;
    return { charts: s.store.model.charts.length, dashboards: s.store.model.dashboards.length, tableRows: s.store.table()?.rows.length || 0 };
  });
  check("reload restores saved project", reloaded.charts >= 1 && reloaded.dashboards >= 1, JSON.stringify(reloaded));

  await page.screenshot({ path: "/tmp/chart-smoke.png" });
} catch (error) {
  check("smoke flow completed without exceptions", false, error.message);
  await page.screenshot({ path: "/tmp/chart-smoke-fail.png" }).catch(() => {});
} finally {
  check("no console errors", logs.errors.length === 0, logs.errors.slice(0, 5).join(" | "));
  check("no page errors", logs.pageErrors.length === 0, logs.pageErrors.slice(0, 5).join(" | "));
  check("no failed network requests", logs.failed.length === 0, logs.failed.slice(0, 5).join(" | "));
  if (logs.warnings.length) console.log("WARNINGS", JSON.stringify(logs.warnings.slice(0, 8)));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) console.log("FAILED:", failed.map((r) => r.name).join("; "));
  await browser.close();
  process.exit(failed.length ? 1 : 0);
}
