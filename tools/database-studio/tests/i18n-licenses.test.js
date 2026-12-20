import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vi from "../js/i18n-vi.js";
import en from "../js/i18n-en.js";
import { DIALECTS, VIEWS, NOTATIONS } from "../js/model.js";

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

test("VI and EN dictionaries have identical keys and no empty strings", () => {
  const viKeys = Object.keys(vi).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(viKeys, enKeys, "dictionary key sets match");
  for (const key of viKeys) {
    assert.ok(typeof vi[key] === "string" && vi[key].length > 0, `vi.${key} non-empty`);
    assert.ok(typeof en[key] === "string" && en[key].length > 0, `en.${key} non-empty`);
  }
});

test("every i18n key referenced in HTML and JS exists in both dictionaries", () => {
  const html = readFileSync(path.join(root, "index.html"), "utf8");
  const referenced = new Set();
  for (const attr of ["data-i18n", "data-i18n-title", "data-i18n-aria", "data-i18n-placeholder"]) {
    const regex = new RegExp(`${attr}="([^"]+)"`, "g");
    let match;
    while ((match = regex.exec(html))) referenced.add(match[1]);
  }
  const keyPattern = /\bt\(\s*["']([a-zA-Z0-9_.-]+)["']/g;
  for (const file of jsFiles) {
    let match;
    const source = readFileSync(file, "utf8");
    while ((match = keyPattern.exec(source))) referenced.add(match[1]);
  }
  for (const key of referenced) {
    assert.ok(Object.prototype.hasOwnProperty.call(vi, key), `missing vi key: ${key}`);
    assert.ok(Object.prototype.hasOwnProperty.call(en, key), `missing en key: ${key}`);
  }
  for (const view of VIEWS) {
    for (const key of [`view.${view}`, `view.${view}.hint`]) assert.ok(vi[key] && en[key], key);
  }
  for (const notation of NOTATIONS) assert.ok(vi[`notation.${notation}`] && en[`notation.${notation}`], notation);
  for (const dialect of DIALECTS) {
    assert.ok(vi[`direction.${["RIGHT", "LEFT", "DOWN", "UP"][0]}`], "direction keys exist");
    assert.ok(vi[`parser.${dialect}`] === undefined || typeof vi[`parser.${dialect}`] === "string");
  }
  for (const parserName of ["node-sql-parser", "builtin", "builtin-fallback", "dbml"]) {
    assert.ok(vi[`parser.${parserName}`] && en[`parser.${parserName}`], `parser.${parserName}`);
  }
});

test("licenses page documents every vendored library and local license files exist", () => {
  const licensesHtml = readFileSync(path.join(root, "licenses.html"), "utf8");
  const expected = [
    "node-sql-parser",
    "@dbml/core",
    "sql-formatter",
    "elkjs",
    "interact.js",
    "D3",
    "Dexie.js",
    "Fuse.js",
    "fflate",
    "jsPDF",
    "svg2pdf.js",
    "big-integer"
  ];
  for (const name of expected) assert.ok(licensesHtml.includes(name), `licenses page mentions ${name}`);
  const licenseFiles = readdirSync(path.join(root, "vendor/licenses"));
  for (const file of [
    "node-sql-parser.txt",
    "dbml-core.txt",
    "sql-formatter.txt",
    "elkjs.txt",
    "interactjs.txt",
    "d3.txt",
    "dexie.txt",
    "fuse.txt",
    "fflate.txt",
    "jspdf.txt",
    "svg2pdf.txt",
    "big-integer.txt"
  ]) {
    assert.ok(licenseFiles.includes(file), `vendor/licenses/${file} exists`);
  }
  for (const required of [
    "vendor/node-sql-parser/mysql.js",
    "vendor/node-sql-parser/postgresql.js",
    "vendor/node-sql-parser/transactsql.js",
    "vendor/elkjs/elk.bundled.js",
    "vendor/dexie/dexie.js",
    "vendor/fuse/fuse.js",
    "vendor/fflate/browser.js",
    "vendor/dbml-core/dbml-core.browser.js",
    "vendor/sql-formatter/sql-formatter.min.js"
  ]) {
    const file = path.join(root, required);
    assert.ok(existsSync(file), `${required} exists`);
    assert.ok(statSync(file).size > 1000, `${required} is a real file`);
  }
});
