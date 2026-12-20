import { chromium } from "playwright";

const URL = process.env.VECTOR_URL || "http://127.0.0.1:8137/tools/vector-studio/index.html";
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
  await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 15000 });
  await page.waitForTimeout(600);
  const state = await page.evaluate(() => {
    const s = window.usadStudio;
    return {
      objects: s.store.model.objects.length,
      artboards: s.store.model.artboards.length,
      tool: s.controller.tool,
      zoom: s.controller.canvas.getZoom(),
      project: s.projects.current?.name || null,
      backend: s.storage.info().backend,
      inspector: document.getElementById("inspector-body")?.textContent?.slice(0, 80)
    };
  });
  console.log("STATE", JSON.stringify(state));
  await page.screenshot({ path: "/tmp/vector-smoke.png", fullPage: false });
} catch (error) {
  console.log("SMOKE FAILED:", error.message);
  await page.screenshot({ path: "/tmp/vector-smoke-fail.png" }).catch(() => {});
} finally {
  console.log("ERRORS", JSON.stringify(logs.errors));
  console.log("PAGE_ERRORS", JSON.stringify(logs.pageErrors));
  console.log("FAILED", JSON.stringify(logs.failed));
  console.log("WARNINGS", JSON.stringify(logs.warnings.slice(0, 10)));
  await browser.close();
}
