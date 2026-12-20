import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeScene, sanitizeObject, createScene, activeArtboard, createArtboard, nextArtboardPlacement } from "../js/model.js";
import { isColorString, parseColor, rgbToHex, hexToRgb, rgbToHsl, hslToRgb, VECTOR_PALETTES } from "../js/color.js";

test("sanitizeObject rejects scripts, bad images and strips unknown props", () => {
  assert.equal(sanitizeObject({ type: "script" }), null);
  assert.equal(sanitizeObject({ type: "image", src: "https://evil.test/x.png" }), null);
  assert.equal(sanitizeObject({ type: "image", src: "data:text/html;base64,PHNjcmlwdD4=" }), null);
  const rect = sanitizeObject({
    type: "rect",
    left: 10,
    top: 20,
    width: 100,
    height: 50,
    fill: "#2877f5",
    onclick: "alert(1)",
    onmouseover: "x",
    src: "javascript:alert(1)",
    opacity: 9,
    scaleX: 1,
    id: "obj_abc1",
    name: "Box"
  });
  assert.equal(rect.type, "rect");
  assert.equal(rect.onclick, undefined);
  assert.equal(rect.onmouseover, undefined);
  assert.equal(rect.src, undefined);
  assert.equal(rect.opacity, 1);
  assert.equal(rect.id, "obj_abc1");
  assert.equal(rect.fill, "#2877f5");
  const badFill = sanitizeObject({ type: "rect", fill: "url(https://evil.test/a)" });
  assert.equal(badFill.fill, null);
  const text = sanitizeObject({ type: "textbox", text: "Hello", fontSize: 24, fontWeight: 700 });
  assert.equal(text.text, "Hello");
  assert.equal(text.fill, "#101f68");
  assert.deepEqual(text.styles, {}, "textboxes always carry a Fabric styles map");
});

test("sanitizeObject preserves safe rich-text styles and rejects unsafe keys", () => {
  const perChar = sanitizeObject({
    type: "textbox",
    text: "Hi",
    styles: { 0: { 0: { fontWeight: 700, fontStyle: "italic", fill: "#123456", onclick: "alert(1)" }, 1: { fontWeight: "evil" } } }
  });
  assert.deepEqual(perChar.styles, { 0: { 0: { fontWeight: 700, fontStyle: "italic", fill: "#123456" } } });
  const ranges = sanitizeObject({
    type: "textbox",
    text: "Hello",
    styles: [{ start: 0, end: 3, style: { fontSize: 28, overline: true, onclick: "x" } }, { start: 4, end: 2, style: { fontSize: 20 } }]
  });
  assert.deepEqual(ranges.styles, [{ start: 0, end: 3, style: { fontSize: 28, overline: true } }]);
});

test("sanitizeObject handles gradients, shadows, filters, groups and paths", () => {
  const gradient = sanitizeObject({
    type: "rect",
    fill: { type: "linear", coords: { x1: 0, y1: 0, x2: 1, y2: 0 }, colorStops: [{ offset: 0, color: "#000" }, { offset: 1, color: "#fff" }] }
  });
  assert.equal(gradient.fill.type, "linear");
  assert.equal(gradient.fill.colorStops.length, 2);
  const badGradient = sanitizeObject({ type: "rect", fill: { type: "radial", colorStops: [] } });
  assert.equal(badGradient.fill, null);
  const shadow = sanitizeObject({ type: "rect", shadow: { color: "#000", blur: 12, offsetX: 2, offsetY: 3 } });
  assert.equal(shadow.shadow.blur, 12);
  const image = sanitizeObject({
    type: "image",
    src: "data:image/png;base64,iVBORw0KGgo=",
    filters: [{ type: "Brightness", brightness: 2 }, { type: "evil" }]
  });
  assert.equal(image.filters.length, 1);
  assert.equal(image.filters[0].brightness, 1);
  const group = sanitizeObject({ type: "group", objects: [{ type: "rect" }, { type: "nope" }] });
  assert.equal(group.objects.length, 1);
  const path = sanitizeObject({ type: "path", path: "M0 0 L10 10 Z" });
  assert.deepEqual(path.path[0], ["M", 0, 0]);
});

test("sanitizeScene restores artboards and rejects malformed input", () => {
  const fresh = createScene("Start");
  assert.equal(fresh.artboards.length, 1);
  assert.equal(activeArtboard(fresh).id, fresh.activeArtboardId);
  const imported = sanitizeScene({
    meta: { name: "Imported" },
    artboards: [],
    objects: [{ type: "rect", width: 40, height: 20 }, { type: "evil" }, null]
  });
  assert.equal(imported.meta.name, "Imported");
  assert.equal(imported.artboards.length, 1);
  assert.equal(imported.objects.length, 1);
  const weird = sanitizeScene({ artboards: "x", objects: 5 });
  assert.equal(weird.artboards.length, 1);
  assert.deepEqual(weird.objects, []);
  const envelope = sanitizeScene({ project: { meta: { name: "Envelope" }, objects: [] } });
  assert.equal(envelope.meta.name, "Envelope");
});

test("artboard helpers place new artboards to the right", () => {
  const scene = createScene();
  scene.artboards.push(createArtboard({ name: "B", x: 0, y: 0, w: 800, h: 600 }));
  const placement = nextArtboardPlacement(scene, 500, 500);
  assert.equal(placement.x, 1080);
  assert.equal(placement.y, 0);
});

test("color helpers validate and convert colours", () => {
  assert.equal(isColorString("#fff"), true);
  assert.equal(isColorString("#2877f5"), true);
  assert.equal(isColorString("rgba(10, 20, 30, 0.5)"), true);
  assert.equal(isColorString("hsl(210, 80%, 50%)"), true);
  assert.equal(isColorString("url(javascript:alert(1))"), false);
  assert.equal(isColorString("expression(alert(1))"), false);
  assert.deepEqual(hexToRgb("#2877f5"), { r: 40, g: 119, b: 245, a: 1 });
  assert.equal(rgbToHex({ r: 40, g: 119, b: 245 }), "#2877f5");
  const hsl = rgbToHsl({ r: 255, g: 0, b: 0 });
  assert.deepEqual([hsl.h, hsl.s, hsl.l], [0, 100, 50]);
  const rgb = hslToRgb({ h: 120, s: 100, l: 50 });
  assert.deepEqual([rgb.r, rgb.g, rgb.b], [0, 255, 0]);
  assert.equal(parseColor("transparent").a, 0);
  assert.ok(VECTOR_PALETTES.length >= 6);
});
