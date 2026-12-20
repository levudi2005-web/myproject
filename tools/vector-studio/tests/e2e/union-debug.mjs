import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
page.on('pageerror', e => console.log('PAGEERR', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
await page.goto('http://127.0.0.1:8137/tools/vector-studio/index.html', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.studioReady === '1');
await page.waitForTimeout(500);
const info = await page.evaluate(async () => {
  const s = window.usadStudio; const c = s.controller; const fabric = c.fabric;
  const r = new fabric.Rect({ left: 100, top: 100, width: 140, height: 100, fill: '#2877f5' }); r.id = 'r1'; r.name = 'Rect';
  const e = new fabric.Ellipse({ left: 180, top: 140, width: 160, height: 120, rx: 80, ry: 60, fill: '#12c99c' }); e.id = 'e1'; e.name = 'Ellipse';
  c.canvas.add(r); c.canvas.add(e); c.canvas.requestRenderAll(); c.commit('history.add');
  c.applySelectionByIds(['r1', 'e1']); s.store.setSelection(['r1','e1']);
  await s.commands.booleanOp('union');
  const obj = s.store.model.objects[0];
  let rebuildError = null;
  try { await c.rebuild(s.store.model); } catch (err) { rebuildError = String(err && err.stack || err); }
  return { keys: Object.keys(obj), sample: JSON.stringify(obj).slice(0, 600), rebuildError, canvasCount: c.canvas.getObjects().length };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
