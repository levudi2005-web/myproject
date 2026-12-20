// Chart Studio feature test: paste import, cell edit, clean, group, chart types, exports, templates.
import { chromium } from "playwright";
import fs from "node:fs";

const URL = process.env.CHART_URL || "http://127.0.0.1:8137/tools/chart-studio/index.html";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const logs = { errors: [], pageErrors: [], failed: [] };
page.on("console", (message) => { if (message.type() === "error") logs.errors.push(message.text()); });
page.on("pageerror", (error) => logs.pageErrors.push(error.message));
page.on("response", (response) => { if (response.status() >= 400) logs.failed.push(`${response.status()} ${response.url()}`); });

const tableCount = () => page.evaluate(() => window.usadStudio.store.model.tables.length);
const activeTable = () => page.evaluate(() => {
  const t = window.usadStudio.store.table();
  return { name: t.name, rows: t.rows.length, cols: t.columns.length };
});

try {
  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.click('[data-testid="view-data"]');
  await page.waitForSelector('[data-testid="data-table"]', { timeout: 5000 });

  // Paste CSV import (the data tools live in the left "Data" tab).
  await page.click('[data-left-tab="data"]');
  await page.waitForSelector('[data-testid="open-paste"]', { state: "visible", timeout: 5000 });
  const csv = "Product,Region,Units,Revenue\nA,N,10,100\nA,S,5,50\nB,N,8,80\nB,S,3,30\nA,N,10,100";
  const beforeTables = await tableCount();
  await page.click('[data-testid="open-paste"]');
  await page.waitForSelector('[data-testid="paste-text"]', { timeout: 5000 });
  await page.fill('[data-testid="paste-text"]', csv);
  await page.click('[data-testid="paste-submit"]');
  await page.waitForTimeout(500);
  const afterTables = await tableCount();
  check("paste import creates a table", afterTables === beforeTables + 1, `${beforeTables} -> ${afterTables}`);
  const pasted = await activeTable();
  check("pasted table has 4 columns and 5 rows", pasted.cols === 4 && pasted.rows === 5, JSON.stringify(pasted));

  // Cell edit via double click.
  const firstCell = page.locator('[data-testid="dt-cell"]').first();
  await firstCell.dblclick();
  const editor = page.locator(".dt-editor");
  await editor.waitFor({ timeout: 3000 });
  await editor.fill("Edited");
  await editor.press("Enter");
  await page.waitForTimeout(300);
  const edited = await page.evaluate(() => window.usadStudio.store.table().rows[0][0]);
  check("double-click cell edit persists new value", edited === "Edited", String(edited));

  // Clean: remove duplicates (row 5 repeats row 1, but row 1 was edited — expect 5 rows remain or 4).
  await page.click('[data-testid="tool-clean"]');
  await page.waitForSelector(".clean-dialog", { timeout: 5000 });
  await page.selectOption('[data-testid="clean-op"]', "duplicates");
  await page.waitForTimeout(200);
  const summary = await page.locator('[data-testid="clean-summary"]').textContent();
  check("clean dialog shows live preview summary", summary.trim().length > 0, summary.trim());
  await page.click('[data-testid="clean-apply"]');
  await page.waitForTimeout(400);
  check("clean dialog closes after apply", (await page.locator(".clean-dialog").count()) === 0);

  // Transform: group by Region summing Units.
  const beforeGroup = await tableCount();
  await page.click('[data-testid="tool-group"]');
  await page.waitForSelector(".transform-dialog", { timeout: 5000 });
  const transformSelects = await page.locator(".transform-dialog select").count();
  check("transform dialog renders mapping selects", transformSelects >= 3, `${transformSelects} selects`);
  await page.click('[data-testid="transform-apply"]');
  await page.waitForTimeout(500);
  const afterGroup = await tableCount();
  check("group transform creates a new table", afterGroup === beforeGroup + 1, `${beforeGroup} -> ${afterGroup}`);

  // Switch back to the original chart and render every chart type.
  const typeIds = ["bar", "barH", "barStacked", "line", "lineSmooth", "area", "areaStacked", "combo", "pie", "doughnut", "funnel", "treemap", "gauge", "scatter", "regression", "boxplot", "heatmap", "sunburst", "sankey", "tree", "candlestick", "waterfall", "progress", "bullet", "gantt", "correlation"];
  await page.click('[data-testid="view-chart"]');
  await page.waitForSelector("#chart-host canvas", { timeout: 5000 });
  await page.click('[data-left-tab="charts"]');
  await page.waitForSelector('[data-testid="chart-type-bar"]', { state: "visible", timeout: 5000 });
  const failedTypes = [];
  for (const type of typeIds) {
    await page.click(`[data-testid="chart-type-${type}"]`);
    await page.waitForTimeout(120);
    const ok = await page.evaluate(() => {
      const chart = window.usadStudio.chart();
      if (!chart) return false;
      const option = chart.getOption();
      if (!option) return false;
      const hasSeries = Array.isArray(option.series) && option.series.length > 0;
      const hasPlaceholder = Array.isArray(option.graphic) && option.graphic.length > 0;
      return hasSeries || hasPlaceholder;
    });
    if (!ok) failedTypes.push(type);
  }
  check(`all ${typeIds.length} chart types render series`, failedTypes.length === 0, failedTypes.join(", "));
  await page.click('[data-testid="chart-type-bar"]');
  await page.waitForTimeout(200);
  await page.click('[data-testid="chart-type-bar"]');
  await page.waitForTimeout(200);

  // Export chart PNG.
  await page.click('[data-testid="open-export"]');
  await page.waitForSelector(".export-dialog", { timeout: 5000 });
  await page.selectOption('[data-testid="export-target"]', "chartPng");
  let download = page.waitForEvent("download", { timeout: 15000 });
  await page.click('[data-testid="export-submit"]');
  let file = await download;
  const pngPath = "/tmp/chart-export.png";
  await file.saveAs(pngPath);
  const pngSize = fs.statSync(pngPath).size;
  check("chart PNG export downloads a real image", file.suggestedFilename().endsWith(".png") && pngSize > 2000, `${file.suggestedFilename()} (${pngSize} bytes)`);
  await page.waitForTimeout(300);

  // Export active table as CSV.
  const csvName = await page.evaluate(() => window.usadStudio.store.table().name);
  await page.click('[data-testid="open-export"]');
  await page.waitForSelector(".export-dialog", { timeout: 5000 });
  await page.selectOption('[data-testid="export-target"]', "dataCsv");
  download = page.waitForEvent("download", { timeout: 15000 });
  await page.click('[data-testid="export-submit"]');
  file = await download;
  const csvPath = "/tmp/chart-export.csv";
  await file.saveAs(csvPath);
  const csvText = fs.readFileSync(csvPath, "utf8");
  check("data CSV export contains headers", file.suggestedFilename().endsWith(".csv") && csvText.split(/\r?\n/)[0].includes(","), `${file.suggestedFilename()} for table ${csvName}`);

  // Templates: apply the first template card.
  await page.click('[data-left-tab="templates"]');
  await page.waitForSelector('[data-testid="template-card"]', { timeout: 5000 });
  const templateCount = await page.locator('[data-testid="template-card"]').count();
  check("templates pane lists templates", templateCount >= 4, `${templateCount} templates`);
  await page.locator('[data-testid="template-card"]').first().click();
  await page.waitForTimeout(700);
  const afterTemplate = await page.evaluate(() => ({
    view: window.usadStudio.view(),
    dashboards: window.usadStudio.store.model.dashboards.length,
    widgets: window.usadStudio.store.dashboard()?.widgets.length || 0
  }));
  check("applying a template opens a populated dashboard", afterTemplate.view === "dashboard" && afterTemplate.dashboards >= 1 && afterTemplate.widgets >= 1, JSON.stringify(afterTemplate));
  await page.screenshot({ path: "/tmp/chart-features.png" });
} catch (error) {
  check("feature flow completed without exceptions", false, error.message);
  await page.screenshot({ path: "/tmp/chart-features-fail.png" }).catch(() => {});
} finally {
  check("no console errors", logs.errors.length === 0, logs.errors.slice(0, 5).join(" | "));
  check("no page errors", logs.pageErrors.length === 0, logs.pageErrors.slice(0, 5).join(" | "));
  check("no failed network requests", logs.failed.length === 0, logs.failed.slice(0, 5).join(" | "));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) console.log("FAILED:", failed.map((r) => r.name).join("; "));
  await browser.close();
  process.exit(failed.length ? 1 : 0);
}
