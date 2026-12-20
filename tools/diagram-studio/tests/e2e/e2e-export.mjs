import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  applyTemplate,
  assert,
  assertEqual,
  checkLogs,
  exportFormat,
  importFile,
  launch,
  modelSnapshot,
  newPage,
  state
} from "./helpers.mjs";

const DIR = "/tmp/diagram-e2e";
mkdirSync(DIR, { recursive: true });

const browser = await launch();
const { page, logs } = await newPage(browser);
console.log("Scenario: export and import round trips");

await applyTemplate(page, "flowchart");
await page.locator('#inspector-body [data-field="diagram-name"]').fill("Xuất thử");
await page.waitForTimeout(200);
await page.keyboard.press("Tab");
const original = await modelSnapshot(page);

const svg = await exportFormat(page, "svg", async (p) => {
  await p.locator('[data-testid="export-transparent"]').check();
});
assertEqual(svg.filename, "Xuất_thử.svg", "SVG filename sanitized and localized");
const svgText = readFileSync(svg.path, "utf8");
assert(svgText.trimStart().startsWith("<svg"), "SVG export starts with svg root");
assert(svgText.includes("</svg>"), "SVG export is complete");
assert(!svgText.includes("data-node-id") && !svgText.includes("data-testid"), "SVG omits interactive data hooks");
assert(!/<script/i.test(svgText), "SVG export contains no script tags");
assert(!/url\(['"]?https?:/i.test(svgText), "SVG export has no remote resource references");
assert(svgText.length > 500, "SVG export contains rendered content");

const png1 = await exportFormat(page, "png", async (p) => {
  await p.locator('[data-testid="export-scale"]').selectOption("1");
});
const png2 = await exportFormat(page, "png", async (p) => {
  await p.locator('[data-testid="export-scale"]').selectOption("2");
});
assertEqual(png2.filename, "Xuất_thử.png", "PNG filename");
const png1Bytes = readFileSync(png1.path);
const png2Bytes = readFileSync(png2.path);
assertEqual(png1Bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "PNG signature valid");
assert(png1Bytes.length > 1000, "PNG has bytes");
assert(png2Bytes.length > png1Bytes.length, "2x PNG larger than 1x PNG");

const pdf = await exportFormat(page, "pdf");
const pdfBytes = readFileSync(pdf.path);
assertEqual(pdf.filename, "Xuất_thử.pdf", "PDF filename");
assertEqual(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-", "PDF signature valid");
assert(pdfBytes.includes(Buffer.from("%%EOF")), "PDF has EOF marker");

const json = await exportFormat(page, "json");
assertEqual(json.filename, "Xuất_thử.json", "JSON filename");
const jsonText = readFileSync(json.path, "utf8");
const parsed = JSON.parse(jsonText);
assertEqual(parsed.format, "usad.diagram/v1", "JSON export format marker");
assertEqual(parsed.app, "USaD Diagram Studio", "JSON export app marker");
assert(typeof parsed.exportedAt === "string" && !Number.isNaN(Date.parse(parsed.exportedAt)), "JSON export timestamp");
assertEqual(parsed.model.meta.name, "Xuất thử", "JSON export preserves diagram name");
assertEqual(parsed.model.nodes.length, original.nodes.length, "JSON export preserves nodes");
assertEqual(parsed.model.edges.length, original.edges.length, "JSON export preserves edges");

const gz = await exportFormat(page, "jsonGz");
assertEqual(gz.filename, "Xuất_thử.json.gz", "JSON gzip filename");
const gzBytes = readFileSync(gz.path);
assertEqual(gzBytes.subarray(0, 2).toString("hex"), "1f8b", "gzip signature valid");
const gzJson = JSON.parse(gunzipSync(gzBytes).toString("utf8"));
assertEqual(gzJson.model.nodes.length, original.nodes.length, "gzip JSON contains model nodes");

// Round-trip via import dialog
await applyTemplate(page, "blank");
assertEqual((await state(page)).nodes, 0, "blank before JSON import");
await importFile(page, json.path);
let current = await state(page);
assertEqual(current.nodes, original.nodes.length, "JSON import restores node count");
assertEqual(current.metaName, "Xuất thử", "JSON import restores diagram name");

await applyTemplate(page, "blank");
await importFile(page, gz.path);
current = await state(page);
assertEqual(current.nodes, original.nodes.length, "gzip import restores node count");
const imported = await modelSnapshot(page);
assertEqual(JSON.stringify(imported.edges), JSON.stringify(original.edges), "import preserves edges");

// Invalid import rejected without destroying the model
const badPath = `${DIR}/broken.json`;
writeFileSync(badPath, "{ not valid json", "utf8");
await page.locator('[data-testid="open-import"]').click();
await page.waitForSelector('[data-testid="import-file"]');
await page.locator('[data-testid="import-file"]').setInputFiles(badPath);
await page.locator('[data-testid="import-submit"]').click();
await page.waitForTimeout(400);
assertEqual(await page.locator("#modal-root .modal-overlay").count(), 1, "invalid import keeps dialog open");
await page.keyboard.press("Escape");
await page.waitForTimeout(220);
current = await state(page);
assertEqual(current.nodes, original.nodes.length, "failed import leaves current model untouched");

// Empty model SVG export rejects gracefully
await applyTemplate(page, "blank");
await page.locator('[data-testid="open-export"]').click();
await page.waitForSelector('[data-testid="export-format"]');
await page.locator('[data-testid="export-submit"]').click();
await page.waitForTimeout(500);
assertEqual(await page.locator('[data-testid="export-format"]').count(), 1, "empty SVG export shows error and keeps dialog open");
await page.keyboard.press("Escape");
await page.waitForTimeout(220);

await checkLogs(logs, "export-import");
await browser.close();
console.log("PASS export-import");
