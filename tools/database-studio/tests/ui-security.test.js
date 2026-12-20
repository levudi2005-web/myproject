import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const jsFiles = walk(path.join(root, "js")).filter((file) => file.endsWith(".js"));

test("studio code avoids innerHTML, eval, native dialogs and network calls", () => {
  const forbidden = [
    [/\.innerHTML\b/, "innerHTML"],
    [/\.outerHTML\b/, "outerHTML"],
    [/insertAdjacentHTML/, "insertAdjacentHTML"],
    [/document\.write\b/, "document.write"],
    [/\beval\s*\(/, "eval()"],
    [/\bnew\s+Function\s*\(/, "new Function()"],
    [/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/, "native alert/confirm/prompt"],
    [/\bfetch\s*\(/, "fetch()"],
    [/XMLHttpRequest/, "XMLHttpRequest"],
    [/sendBeacon/, "sendBeacon"],
    [/WebSocket/, "WebSocket"],
    [/https?:\/\/(?:cdn\.|unpkg|cdnjs)/, "CDN dependency"]
  ];
  for (const file of jsFiles) {
    const source = stripComments(readFileSync(file, "utf8"));
    for (const [pattern, label] of forbidden) {
      assert.equal(pattern.test(source), false, `${path.relative(root, file)} must not use ${label}`);
    }
  }
});

test("no inline event handlers or external scripts in studio HTML", () => {
  for (const page of ["index.html", "licenses.html"]) {
    const html = readFileSync(path.join(root, page), "utf8");
    assert.equal(/\son[a-z]+\s*=\s*["']/i.test(html), false, `${page} has no inline event handlers`);
    assert.equal(/<script[^>]+src=["']https?:/i.test(html), false, `${page} loads no remote scripts`);
    assert.equal(/cdn\.jsdelivr|unpkg\.com|cdnjs/i.test(html), false, `${page} has no CDN URLs`);
  }
  const indexHtml = readFileSync(path.join(root, "index.html"), "utf8");
  for (const required of [
    "vendor/d3/d3.min.js",
    "vendor/interactjs/interact.min.js",
    "vendor/sql-formatter/sql-formatter.min.js",
    "vendor/jspdf/jspdf.umd.min.js",
    "vendor/svg2pdf/svg2pdf.umd.min.js",
    "js/main.js"
  ]) {
    assert.ok(indexHtml.includes(required), `index.html loads ${required}`);
  }
  const styleCss = readFileSync(path.join(root, "style.css"), "utf8");
  assert.equal(/cdn\.jsdelivr|unpkg\.com|cdnjs/i.test(styleCss), false, "style.css has no CDN imports");
});

test("all static ES module imports resolve to existing files", () => {
  const importPattern = /(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const file of jsFiles) {
    const source = readFileSync(file, "utf8");
    let match;
    while ((match = importPattern.exec(source))) {
      const spec = match[1];
      if (!spec.startsWith(".")) continue;
      const target = path.resolve(path.dirname(file), spec.split("?")[0]);
      assert.ok(existsSync(target), `${path.relative(root, file)} imports missing ${spec}`);
    }
  }
});
