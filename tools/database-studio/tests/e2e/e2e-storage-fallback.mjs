import { chromium } from "playwright";
import { launch, assert, assertEqual } from "./helpers.mjs";

const browser = await launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  try {
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
  } catch {
    /* ignore */
  }
});
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(error.message));
await page.goto("https://usad.duckdns.org/tools/database-studio/", { waitUntil: "domcontentloaded", timeout: 30000 });
await page.waitForFunction(() => window.usadStudio && document.querySelector("#status-counts")?.textContent?.length > 0, { timeout: 20000 });
await page.waitForTimeout(1000);
const backend = await page.locator("#status-backend").innerText();
const toasts = await page.locator(".toast-message").allInnerTexts();
console.log("  backend:", backend, "| toasts:", JSON.stringify(toasts));
assert(/localStorage|bộ nhớ|memory/i.test(backend), "fallback backend is reported");
assert(toasts.some((text) => text.includes("IndexedDB")), "IndexedDB-unavailable warning shown");
await page.locator("#btn-new-table").click();
await page.waitForTimeout(1300);
assertEqual(await page.evaluate(() => window.usadStudio.store.model.tables.length), 1, "app still works without IndexedDB");
assertEqual(pageErrors.length, 0, "no page errors without IndexedDB");
await context.close();
await browser.close();
console.log("STORAGE FALLBACK TEST PASSED");
