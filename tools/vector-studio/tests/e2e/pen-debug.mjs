import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('pageerror', e => console.log('PAGEERR', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
await page.goto('http://127.0.0.1:8137/tools/vector-studio/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === '1');
await page.waitForTimeout(500);
await page.locator('[data-testid="tool-pen"]').click();
await page.waitForTimeout(200);
console.log('tool=', await page.evaluate(() => window.usadStudio.controller.tool));
const pts = await page.evaluate(() => { const s = window.usadStudio; const rect = s.controller.canvas.upperCanvasEl.getBoundingClientRect(); return [[500,150],[600,220],[540,320]].map(([x,y]) => { const p = s.controller.worldToScreen(x,y); return { x: rect.left + p.x, y: rect.top + p.y }; }); });
for (const p of pts) { await page.mouse.click(p.x, p.y); await page.waitForTimeout(150); console.log('anchors', await page.evaluate(() => window.usadStudio.controller.pen.anchors.length)); }
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
console.log('objects', await page.evaluate(() => window.usadStudio.store.model.objects.length));
await browser.close();
