import { chromium } from "playwright";

const URL = process.env.VECTOR_URL || "http://127.0.0.1:8137/tools/vector-studio/index.html";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const logs = { errors: [], warnings: [], pageErrors: [], failed: [] };
page.on("console", (m) => {
  if (m.type() === "error") logs.errors.push(m.text());
  if (m.type() === "warning") logs.warnings.push(m.text());
});
page.on("pageerror", (e) => { logs.pageErrors.push(e.message); console.log("PAGEERR", e.message, e.stack); });
page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLEERR", m.text()); });
page.on("response", (r) => { if (r.status() >= 400) logs.failed.push(`${r.status()} ${r.url()}`); });
const assert = (cond, label) => { if (!cond) throw new Error(`ASSERT: ${label}`); console.log("ok -", label); };

await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 20000 });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 15000 });
await page.waitForTimeout(500);

const worldToClient = async (x, y) => page.evaluate(([wx, wy]) => {
  const s = window.usadStudio;
  const rect = s.controller.canvas.upperCanvasEl.getBoundingClientRect();
  const p = s.controller.worldToScreen(wx, wy);
  return { x: rect.left + p.x, y: rect.top + p.y };
}, [x, y]);

const drag = async (x1, y1, x2, y2) => {
  const a = await worldToClient(x1, y1);
  const b = await worldToClient(x2, y2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(280);
};

await page.locator('[data-testid="tool-rect"]').click();
await drag(120, 120, 320, 260);
let state = await page.evaluate(() => {
  const s = window.usadStudio;
  return { count: s.store.model.objects.length, type: s.store.model.objects[0]?.type, w: s.store.model.objects[0]?.width, h: s.store.model.objects[0]?.height, selected: [...s.store.selection] };
});
console.log("after rect", JSON.stringify(state));
assert(state.count === 1 && state.type === "rect", "rectangle created");
assert(Math.abs((state.w || 0) - 200) < 8, "rectangle width ~200");

await page.locator('[data-testid="tool-ellipse"]').click();
await drag(220, 160, 420, 300);
state = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length, types: window.usadStudio.store.model.objects.map((o) => o.type) }));
console.log("after ellipse", JSON.stringify(state));
assert(state.count === 2, "ellipse added");

await page.evaluate(() => {
  const s = window.usadStudio;
  s.controller.applySelectionByIds(s.store.model.objects.map((o) => o.id));
  s.store.setSelection(s.store.model.objects.map((o) => o.id));
});
await page.waitForTimeout(150);
await page.locator('[data-testid="boolean-union"]').click();
await page.waitForTimeout(500);
state = await page.evaluate(() => {
  const s = window.usadStudio;
  return { count: s.store.model.objects.length, type: s.store.model.objects[0]?.type, name: s.store.model.objects[0]?.name };
});
console.log("after union", JSON.stringify(state));
assert(state.count === 1 && state.type === "path", "boolean union produced one path");

await page.locator('[data-testid="undo"]').click();
await page.waitForTimeout(450);
state = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length }));
console.log("after undo", JSON.stringify(state));
assert(state.count === 2, "undo restored two objects");
await page.locator('[data-testid="redo"]').click();
await page.waitForTimeout(450);
state = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length }));
assert(state.count === 1, "redo returned to union result");

await page.locator('[data-testid="tool-pen"]').click();
for (const [x, y] of [[500, 150], [600, 220], [540, 320]]) {
  const p = await worldToClient(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}
await page.keyboard.press("Enter");
console.log("pen debug", JSON.stringify(await page.evaluate(() => ({ tool: window.usadStudio.controller.tool, anchors: window.usadStudio.controller.pen.anchors.length }))));
await page.waitForTimeout(400);
state = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length, last: window.usadStudio.store.model.objects.at(-1)?.type }));
console.log("after pen", JSON.stringify(state));
assert(state.count === 2 && state.last === "path", "pen created a path");

await page.locator('[data-left-tab="templates"]').click();
await page.waitForTimeout(150);
await page.locator('[data-template-id="socialPost"]').first().click();
await page.waitForTimeout(900);
state = await page.evaluate(() => {
  const s = window.usadStudio;
  return { count: s.store.model.objects.length, artboard: { w: s.store.model.artboards[0].w, h: s.store.model.artboards[0].h }, types: [...new Set(s.store.model.objects.map((o) => o.type))] };
});
console.log("after template", JSON.stringify(state));
assert(state.count >= 5, "template created objects");
assert(state.artboard.w === 1080 && state.artboard.h === 1080, "template resized artboard");

await page.locator('[data-testid="open-export"]').click();
await page.waitForSelector('[data-testid="export-format"]');
await page.locator('[data-testid="export-format"]').selectOption("svg");
const downloadPromise = page.waitForEvent("download", { timeout: 15000 });
await page.locator('[data-testid="export-submit"]').click();
const download = await downloadPromise;
const svgPath = await download.path();
const fs = await import("node:fs/promises");
const svgText = await fs.readFile(svgPath, "utf8");
console.log("svg export", download.suggestedFilename(), svgText.length);
assert(svgText.includes("<svg") && svgText.includes("</svg>"), "SVG export valid");

await page.keyboard.press("Escape");
await page.waitForTimeout(250);
await page.evaluate(() => window.usadStudio.projects.saveNow({ force: true }));
await page.waitForTimeout(600);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === "1", { timeout: 15000 });
await page.waitForTimeout(700);
state = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length, artboardW: window.usadStudio.store.model.artboards[0].w }));
console.log("after reload", JSON.stringify(state));
assert(state.count >= 5 && state.artboardW === 1080, "project restored after reload");

await page.screenshot({ path: "/tmp/vector-check.png" });
console.log("ERRORS", JSON.stringify(logs.errors));
console.log("PAGE_ERRORS", JSON.stringify(logs.pageErrors));
console.log("FAILED", JSON.stringify(logs.failed));
console.log("WARNINGS", JSON.stringify(logs.warnings.slice(0, 15)));
await browser.close();

