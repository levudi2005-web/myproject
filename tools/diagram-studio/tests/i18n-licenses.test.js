import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const sharedVendor = path.resolve(root, "..", "_shared", "vendor");

test("diagram licenses page documents every shared vendored library and license files exist", () => {
  const licensesHtml = readFileSync(path.join(root, "licenses.html"), "utf8");
  const expected = [
    { name: "dagre", file: "dagre.txt" },
    { name: "jsPDF", file: "jspdf.txt" },
    { name: "svg2pdf.js", file: "svg2pdf.txt" },
    { name: "Dexie.js", file: "dexie.txt" },
    { name: "fflate", file: "fflate.txt" }
  ];
  for (const { name, file } of expected) {
    assert.ok(licensesHtml.includes(name), `licenses page mentions ${name}`);
    assert.ok(licensesHtml.includes(`../_shared/vendor/licenses/${file}`), `licenses page links ${file}`);
    const licensePath = path.join(sharedVendor, "licenses", file);
    assert.ok(existsSync(licensePath), `shared license ${file} exists`);
    assert.ok(statSync(licensePath).size > 500, `shared license ${file} is a real license text`);
  }
});

test("diagram page loads pinned shared vendor scripts and no runtime CDN code", () => {
  const html = readFileSync(path.join(root, "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]);
  const expected = [
    "../_shared/vendor/dagre/dagre.min.js",
    "../_shared/vendor/jspdf/jspdf.umd.min.js",
    "../_shared/vendor/svg2pdf/svg2pdf.umd.min.js"
  ];
  for (const script of expected) {
    assert.ok(scripts.includes(script), `index.html loads ${script}`);
    const file = path.resolve(root, script);
    assert.ok(existsSync(file), `${script} exists`);
    assert.ok(statSync(file).size > 1000, `${script} is a real vendored file`);
  }
  for (const script of scripts) {
    assert.ok(!/^https?:\/\//i.test(script), `no remote runtime script: ${script}`);
    assert.ok(!script.includes("node_modules"), `no node_modules script: ${script}`);
  }
  const required = ["../_shared/vendor/dexie/dexie.js", "../_shared/vendor/fflate/browser.js"];
  for (const script of required) {
    const file = path.resolve(root, "..", "_shared", "vendor", script.split("/").slice(3).join("/"));
    assert.ok(existsSync(file), `shared vendor library ${script} exists`);
    assert.ok(statSync(file).size > 1000, `${script} is a real vendored file`);
  }
});
