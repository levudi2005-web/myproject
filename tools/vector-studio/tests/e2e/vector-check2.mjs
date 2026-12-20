import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = []; page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERR', e.message); });
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLEERR', m.text()); });
const assert = (c, l) => { if (!c) throw new Error('ASSERT ' + l); console.log('ok -', l); };
await page.goto('http://127.0.0.1:8137/tools/vector-studio/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === '1');
await page.waitForTimeout(500);
const w2c = (x, y) => page.evaluate(([wx, wy]) => { const s = window.usadStudio; const rect = s.controller.canvas.upperCanvasEl.getBoundingClientRect(); const p = s.controller.worldToScreen(wx, wy); return { x: rect.left + p.x, y: rect.top + p.y }; }, [x, y]);
const drag = async (x1, y1, x2, y2) => { const a = await w2c(x1, y1), b = await w2c(x2, y2); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(250); };
// rect + inspector
await page.locator('[data-testid="tool-rect"]').click();
await drag(100, 100, 260, 220);
await page.waitForTimeout(200);
let info = await page.evaluate(() => ({ sel: [...window.usadStudio.store.selection], fillType: document.querySelector('[data-testid="fill-type"]')?.value, strokeWidth: Boolean(document.querySelector('[data-testid="stroke-width"]')), hasX: Boolean(document.querySelector('[data-testid="inspector-x"]')) }));
console.log('inspector', JSON.stringify(info));
assert(info.sel.length === 1 && info.fillType === 'solid' && info.hasX, 'inspector shows fill and transform');
const colorInput = page.locator('[data-testid="fill-color"]');
await colorInput.evaluate((el) => { el.value = '#12c99c'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(200);
let fill = await page.evaluate(() => window.usadStudio.store.model.objects[0].fill);
assert(fill === '#12c99c', 'fill colour applied');
await page.locator('[data-testid="fill-type"]').selectOption('linear');
await page.waitForTimeout(250);
fill = await page.evaluate(() => { const f = window.usadStudio.store.model.objects[0].fill; return f && f.type; });
assert(fill === 'linear', 'linear gradient applied');
// text
await page.locator('[data-testid="tool-text"]').click();
const tp = await w2c(400, 120); await page.mouse.click(tp.x, tp.y); await page.waitForTimeout(250);
await page.keyboard.type('Hello USaD');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
info = await page.evaluate(() => { const objs = window.usadStudio.store.model.objects; return { count: objs.length, last: objs.at(-1)?.type, text: objs.at(-1)?.text }; });
console.log('text', JSON.stringify(info));
assert(info.last === 'textbox' && String(info.text).includes('Hello'), 'textbox created and edited');
// layers panel
await page.locator('[data-right-tab="layers"]').click(); await page.waitForTimeout(150);
const rows = await page.locator('[data-testid="layer-row"]').count();
assert(rows === 2, 'layers panel lists both objects');
await page.locator('[data-testid="layer-row"]').nth(1).click(); await page.waitForTimeout(200);
info = await page.evaluate(() => ({ sel: [...window.usadStudio.store.selection] }));
assert(info.sel.length === 1, 'layer click selects object');
// artboards dialog
await page.locator('[data-testid="open-artboards"]').click(); await page.waitForSelector('[data-testid="artboard-add"]');
await page.locator('[data-testid="artboard-new-name"]').fill('Second');
await page.locator('[data-testid="artboard-add"]').click(); await page.waitForTimeout(300);
info = await page.evaluate(() => ({ count: window.usadStudio.store.model.artboards.length, active: window.usadStudio.store.model.artboards.find(a => a.id === window.usadStudio.store.model.activeArtboardId)?.name }));
console.log('artboards', JSON.stringify(info));
assert(info.count === 2 && info.active === 'Second', 'artboard added and activated');
await page.keyboard.press('Escape'); await page.waitForTimeout(250);
// assets insert
await page.locator('[data-left-tab="assets"]').click(); await page.waitForTimeout(200);
const assetCount = await page.locator('[data-testid="asset-card"]').count();
assert(assetCount > 0, 'asset cards render');
await page.locator('[data-testid="asset-card"]').first().click(); await page.waitForTimeout(350);
info = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length }));
console.log('assets', JSON.stringify(info));
assert(info.count === 3, 'asset inserted');
// undo asset insert
await page.locator('[data-testid="undo"]').click(); await page.waitForTimeout(350);
info = await page.evaluate(() => ({ count: window.usadStudio.store.model.objects.length, canvas: window.usadStudio.controller.canvas.getObjects().length }));
assert(info.count === 2 && info.canvas === 2, 'undo removed asset from model and canvas');
console.log('ERRORS', JSON.stringify(errors));
await page.screenshot({ path: '/tmp/vector-check2.png' });
await browser.close();
