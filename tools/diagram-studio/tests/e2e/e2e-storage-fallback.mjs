import { addShape, assert, assertEqual, checkLogs, launch, newPage, state } from "./helpers.mjs";

const browser = await launch();
const { page, logs } = await newPage(browser, {
  initScript: () => {
    try {
      Object.defineProperty(window, "indexedDB", { configurable: true, get: () => undefined });
    } catch {
      /* ignore */
    }
  }
});
page.on("dialog", (dialog) => dialog.accept());
console.log("Scenario: localStorage fallback when IndexedDB is unavailable");

const info = await page.evaluate(() => window.usadStudio.projects.storage.info());
assertEqual(info.backend, "localStorage", "storage falls back to localStorage");
assertEqual(info.indexedDB, false, "storage reports IndexedDB unavailable");
assert(info.fallbackReason.length > 0, `fallback reason recorded: ${info.fallbackReason}`);

let current = await state(page);
assert(current.backend.length > 0, `backend label shown: ${current.backend}`);
const firstId = current.projectId;
assert(Boolean(firstId), "project still created in fallback mode");

await addShape(page, "rect");
await page.waitForFunction(() => document.querySelector('[data-testid="status-save"]')?.dataset.state === "saved", {
  timeout: 6000
});
const stored = await page.evaluate(() => {
  const raw = localStorage.getItem("usad_diagram");
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return { projectCount: Object.keys(parsed.projects || {}).length, hasActive: Boolean(parsed.settings?.activeProjectId) };
});
assert(stored && stored.projectCount === 1, "localStorage contains saved project");
assert(stored.hasActive, "localStorage stores active project id");

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1");
await page.waitForTimeout(450);
current = await state(page);
assertEqual(current.projectId, firstId, "reload restores project from localStorage");
assertEqual(current.nodes, 1, "reload restores nodes from localStorage");
const infoAfter = await page.evaluate(() => window.usadStudio.projects.storage.info());
assertEqual(infoAfter.backend, "localStorage", "fallback backend persists after reload");

await checkLogs(logs, "storage-fallback");
await browser.close();
console.log("PASS storage-fallback");
