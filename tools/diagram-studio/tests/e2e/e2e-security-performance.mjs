import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { assert, assertEqual, checkLogs, exportFormat, importFile, launch, modelSnapshot, newPage } from "./helpers.mjs";

const DIR = "/tmp/diagram-e2e";
mkdirSync(DIR, { recursive: true });

const XSS = `<img src=x onerror="window.__xss=1"><script>window.__xss=2<\/script>`;
const nodes = [];
for (let i = 0; i < 80; i += 1) {
  nodes.push({
    id: `n${i + 1}`,
    type: i === 0 ? "script" : i % 3 === 0 ? "decision" : "rect",
    x: (i % 8) * 90,
    y: Math.floor(i / 8) * 70,
    w: 120,
    h: 60,
    label: i === 0 ? XSS : `Bước ${i + 1}`,
    fill: i === 0 ? "url(javascript:alert(1))" : "#ffffff",
    stroke: i === 0 ? "javascript:alert(1)" : "#5f76a4",
    textColor: "#101f68",
    fontSize: 13
  });
}
const edges = [];
for (let i = 0; i < 79; i += 1) {
  edges.push({
    id: `e${i + 1}`,
    from: `n${i + 1}`,
    to: `n${i + 2}`,
    label: i === 0 ? XSS : "",
    color: "#5f76a4",
    width: 2,
    style: "solid",
    routing: "straight",
    arrowStart: false,
    arrowEnd: true
  });
}
const payload = {
  format: "usad.diagram/v1",
  app: "USaD Diagram Studio",
  model: {
    format: "usad.diagram/v1",
    meta: { name: `Sơ đồ ${XSS}`, category: "flowchart" },
    settings: { layoutDirection: "TB", grid: true, snap: 8, gridSize: 22 },
    nodes,
    edges
  }
};
const payloadPath = `${DIR}/large-malicious.json`;
writeFileSync(payloadPath, JSON.stringify(payload), "utf8");

const browser = await launch();
const { page, logs } = await newPage(browser);
page.on("dialog", (dialog) => dialog.accept());
console.log("Scenario: imported-data safety and large-diagram performance");

await page.evaluate(() => {
  window.__xss = undefined;
});
const baselineBodyImages = await page.evaluate(() => document.querySelectorAll("img").length);

await importFile(page, payloadPath);
const imported = await modelSnapshot(page);
assertEqual(imported.nodes.length, 80, "imported 80 nodes");
assertEqual(imported.edges.length, 79, "imported 79 edges");
assertEqual(imported.nodes[0].type, "rect", "unknown node type coerced to rect");
assert(!/javascript:/i.test(imported.nodes[0].fill), "unsafe fill color sanitized");
assert(!/javascript:/i.test(imported.nodes[0].stroke), "unsafe stroke color sanitized");
assert(imported.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)), "imported coordinates finite");
assert(imported.nodes[0].label.includes("<img"), "malicious label kept as literal text");
assertEqual(await page.evaluate(() => window.__xss), undefined, "no injected script executed");

const domSafety = await page.evaluate(() => {
  const svg = document.querySelector('[data-testid="canvas-svg"]');
  return {
    imgs: svg.querySelectorAll("img").length,
    scripts: svg.querySelectorAll("script").length,
    bodyImgs: document.querySelectorAll("img").length,
    onerrorAttrs: [...svg.querySelectorAll("*")].filter((node) => node.hasAttribute("onerror")).length,
    jsHrefs: [...svg.querySelectorAll("*")].filter((node) => {
      for (const attr of node.attributes || []) {
        if (/^\s*javascript:/i.test(attr.value)) return true;
      }
      return false;
    }).length
  };
});
assertEqual(domSafety.imgs, 0, "no img elements injected into canvas");
assertEqual(domSafety.scripts, 0, "no script elements injected into canvas");
assertEqual(domSafety.onerrorAttrs, 0, "no onerror attributes in rendered DOM");
assertEqual(domSafety.jsHrefs, 0, "no javascript: URLs in rendered DOM");
assertEqual(domSafety.bodyImgs, baselineBodyImages, "no img elements injected anywhere in page");

// Large diagram auto layout through UI
const layoutMs = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const start = performance.now();
      document.querySelector('[data-testid="auto-layout"]').click();
      requestAnimationFrame(() => resolve(performance.now() - start));
    })
);
assert(layoutMs < 5000, `auto layout on 80 nodes finished quickly (${Math.round(layoutMs)}ms)`);
const laidOut = await modelSnapshot(page);
const ids = new Set(laidOut.nodes.map((node) => node.id));
assertEqual(ids.size, 80, "auto layout keeps node ids unique");
assert(laidOut.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)), "layout coordinates remain finite");

const exportStart = Date.now();
const svg = await exportFormat(page, "svg");
const exportMs = Date.now() - exportStart;
assert(exportMs < 10000, `SVG export of 80 nodes completed (${exportMs}ms)`);
const svgText = readFileSync(svg.path, "utf8");
assert(svgText.length > 10000, "large SVG export has substantial content");
const parsedSvg = await page.evaluate((text) => {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const elements = [...doc.querySelectorAll("*")];
  const attributes = elements.flatMap((element) => [...element.attributes]);
  return {
    parseError: Boolean(doc.querySelector("parsererror")),
    imgs: elements.filter((element) => element.tagName.toLowerCase() === "img").length,
    scripts: elements.filter((element) => element.tagName.toLowerCase() === "script").length,
    inlineEvents: attributes.filter((attribute) => /^on/i.test(attribute.name)).length,
    jsUrls: attributes.filter((attribute) => /^\s*javascript:/i.test(attribute.value)).length
  };
}, svgText);
assertEqual(parsedSvg.parseError, false, "exported SVG is well-formed XML");
assertEqual(parsedSvg.imgs, 0, "exported SVG contains no img elements");
assertEqual(parsedSvg.scripts, 0, "exported SVG contains no script elements");
assertEqual(parsedSvg.inlineEvents, 0, "exported SVG contains no inline event handlers");
assertEqual(parsedSvg.jsUrls, 0, "exported SVG contains no javascript URLs");
assert(svgText.includes("&lt;img"), "exported SVG escapes malicious label text");
assert(!svgText.includes("data-node-id"), "exported SVG strips editor hooks");
assert(svgText.includes("Bước 2"), "exported SVG includes regular labels");

await checkLogs(logs, "security-performance");
await browser.close();
console.log("PASS security-performance");
