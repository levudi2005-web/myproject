// Chart Studio layout/responsive test: view overflow, mobile modal fit, theme switch.
import { chromium } from "playwright";

const URL = process.env.CHART_URL || "http://127.0.0.1:8137/tools/chart-studio/index.html";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ headless: true });
const errors = [];

async function openPage(viewport) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 20000 });
  await page.waitForTimeout(600);
  return { context, page };
}

const overflow = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));

try {
  const desktop = await openPage({ width: 1440, height: 900 });
  const d = desktop.page;
  let box = await overflow(d);
  check("desktop chart view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  await d.screenshot({ path: "/tmp/chart-layout-desktop-chart.png" });
  await d.click('[data-testid="view-data"]');
  await d.waitForSelector('[data-testid="data-table"]', { timeout: 5000 });
  await d.screenshot({ path: "/tmp/chart-layout-desktop-data.png" });
  box = await overflow(d);
  check("desktop data view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  await d.click('[data-testid="view-dashboard"]');
  await d.waitForSelector('[data-testid="dashboard-canvas"]', { timeout: 5000 });
  await d.waitForTimeout(500);
  await d.screenshot({ path: "/tmp/chart-layout-desktop-dashboard.png" });
  box = await overflow(d);
  check("desktop dashboard view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  await d.click("#theme-dark");
  await d.waitForTimeout(500);
  const dark = await d.evaluate(() => document.documentElement.dataset.theme);
  check("dark theme switch applies", dark === "dark", String(dark));
  const darkCanvas = await d.locator('[data-testid="dash-chart"] canvas').count();
  check("dashboard charts re-render in dark theme", darkCanvas >= 1, `${darkCanvas} canvases`);
  await d.screenshot({ path: "/tmp/chart-layout-desktop-dark.png" });
  await desktop.context.close();

  const mobile = await openPage({ width: 390, height: 844 });
  const m = mobile.page;
  box = await overflow(m);
  check("mobile chart view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  const chartCanvas = await m.locator("#chart-host canvas").count();
  check("mobile chart view renders the chart canvas", chartCanvas >= 1, `${chartCanvas} canvases`);
  await m.screenshot({ path: "/tmp/chart-layout-mobile-chart.png" });
  await m.click('[data-testid="view-data"]');
  await m.waitForSelector('[data-testid="data-table"]', { timeout: 5000 });
  box = await overflow(m);
  check("mobile data view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  await m.screenshot({ path: "/tmp/chart-layout-mobile-data.png" });
  await m.click('[data-testid="open-help"]');
  await m.waitForSelector(".help-dialog", { timeout: 5000 });
  const modal = await m.locator("#modal-root .modal").boundingBox();
  check("mobile help dialog fits viewport", Boolean(modal) && modal.x >= 0 && modal.x + modal.width <= 391, JSON.stringify(modal));
  await m.keyboard.press("Escape");
  await m.click('[data-testid="view-dashboard"]');
  await m.waitForSelector('[data-testid="dashboard-canvas"]', { timeout: 5000 });
  await m.waitForTimeout(400);
  box = await overflow(m);
  check("mobile dashboard view has no horizontal overflow", box.sw <= box.iw + 1, JSON.stringify(box));
  await m.screenshot({ path: "/tmp/chart-layout-mobile-dashboard.png" });
  await mobile.context.close();
} catch (error) {
  check("layout flow completed without exceptions", false, error.message);
} finally {
  check("no console/page errors", errors.length === 0, errors.slice(0, 4).join(" | "));
  const failed = results.filter((r) => !r.ok);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) console.log("FAILED:", failed.map((r) => r.name).join("; "));
  await browser.close();
  process.exit(failed.length ? 1 : 0);
}
