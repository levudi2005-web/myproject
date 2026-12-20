import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DIAGRAM_VI } from "../js/i18n-vi.js";
import { DIAGRAM_EN } from "../js/i18n-en.js";
import { messageFrom } from "../js/i18n.js";
import { COMMON_VI } from "../../_shared/js/i18n-common-vi.js";
import { COMMON_EN } from "../../_shared/js/i18n-common-en.js";
import { SHAPE_CATEGORIES, SHAPE_IDS, SHAPES } from "../js/shapes.js";
import { LAYOUT_DIRECTIONS } from "../js/layout.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const jsFiles = walk(path.join(root, "js")).filter((file) => file.endsWith(".js"));
const vi = { ...COMMON_VI, ...DIAGRAM_VI };
const en = { ...COMMON_EN, ...DIAGRAM_EN };

test("VI and EN diagram dictionaries have identical keys and no empty strings", () => {
  assert.deepEqual(Object.keys(DIAGRAM_VI).sort(), Object.keys(DIAGRAM_EN).sort());
  for (const key of Object.keys(DIAGRAM_VI)) {
    assert.equal(typeof DIAGRAM_VI[key] === "string" && DIAGRAM_VI[key].length > 0, true, `vi.${key}`);
    assert.equal(typeof DIAGRAM_EN[key] === "string" && DIAGRAM_EN[key].length > 0, true, `en.${key}`);
  }
});

test("every i18n key referenced in HTML and JS exists in the merged dictionaries", () => {
  const html = readFileSync(path.join(root, "index.html"), "utf8");
  const referenced = new Set();
  for (const attr of ["data-i18n", "data-i18n-title", "data-i18n-aria", "data-i18n-placeholder"]) {
    const regex = new RegExp(`${attr}="([^"]+)"`, "g");
    let match;
    while ((match = regex.exec(html))) referenced.add(match[1]);
  }
  const literalPattern = /\bt\(\s*["']([a-zA-Z0-9_.-]+)["']/g;
  for (const file of jsFiles) {
    const source = readFileSync(file, "utf8");
    let match;
    while ((match = literalPattern.exec(source))) referenced.add(match[1]);
  }
  for (const key of referenced) {
    assert.equal(Object.prototype.hasOwnProperty.call(vi, key), true, `missing vi key: ${key}`);
    assert.equal(Object.prototype.hasOwnProperty.call(en, key), true, `missing en key: ${key}`);
  }
  assert.equal(referenced.size > 80, true, "static scan found a meaningful number of keys");
});

test("dynamic keys for shapes, categories, directions, history and status all exist", () => {
  const has = (key) => typeof vi[key] === "string" && vi[key].length > 0 && typeof en[key] === "string" && en[key].length > 0;
  for (const type of SHAPE_IDS) {
    assert.equal(has(`shape.${type}`), true, `shape.${type}`);
    assert.equal(SHAPE_CATEGORIES.includes(SHAPES[type].category), true, `${type} category`);
  }
  for (const category of SHAPE_CATEGORIES) {
    assert.equal(has(`category.${category}`), true, `category.${category}`);
  }
  for (const direction of LAYOUT_DIRECTIONS) {
    assert.equal(has(`direction.${direction}`), true, `direction.${direction}`);
  }
  for (const key of [
    "history.add",
    "history.connect",
    "history.delete",
    "history.duplicate",
    "history.paste",
    "history.property",
    "history.rename",
    "history.template",
    "history.layout",
    "history.import",
    "history.initial",
    "status.backendIndexedDB",
    "status.backendLocal",
    "status.backendMemory",
    "status.saving",
    "status.dirty",
    "status.error",
    "status.saved"
  ]) {
    assert.equal(has(key), true, key);
  }
  // Every history.* literal used in code must be translated.
  const historyKeys = new Set();
  for (const file of jsFiles) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/["'](history\.[a-zA-Z0-9_.]+)["']/g)) historyKeys.add(match[1]);
  }
  assert.equal(historyKeys.size >= 8, true);
  for (const key of historyKeys) {
    assert.equal(has(key), true, `history key ${key}`);
  }
});

test("messageFrom maps error objects and string codes to translated messages", () => {
  const invalid = messageFrom(Object.assign(new Error("invalid_file"), { code: "invalid_file" }));
  assert.equal(invalid, COMMON_VI["err.invalid_file"]);
  assert.notEqual(invalid, COMMON_EN["err.invalid_file"]);
  assert.equal(messageFrom("unsupported_file"), COMMON_VI["err.unsupported_file"]);
  assert.equal(messageFrom({ code: "empty_svg" }), COMMON_VI["err.empty_svg"]);
  assert.equal(messageFrom({}), COMMON_VI["err.unknown"]);
});

test("Vietnamese and English translations actually differ for core UI strings", () => {
  for (const key of ["toolbar.undo", "toolbar.export", "sidebar.title", "inspector.title", "canvas.emptyTitle"]) {
    assert.notEqual(DIAGRAM_VI[key], DIAGRAM_EN[key], key);
  }
  assert.equal(DIAGRAM_VI["app.title"], "USaD Diagram Studio");
  assert.equal(DIAGRAM_EN["app.title"], "USaD Diagram Studio");
});
