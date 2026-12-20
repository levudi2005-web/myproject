import test from "node:test";
import assert from "node:assert/strict";
import { addEdge, addNode, createModel } from "../js/model.js";
import {
  EXPORT_FORMATS,
  buildProjectExport,
  diagramSvgText,
  parseDiagramBytes,
  parseDiagramText,
  projectGzipBytes,
  projectJsonText,
  sanitizeFilename
} from "../js/export.js";
import { buildScene } from "../js/scene.js";
import { sceneHasContent, sceneToSvgString } from "../js/scene-svg.js";
import { buildTemplate } from "../js/templates.js";
import { SHAPE_IDS } from "../js/shapes.js";

function sampleModel() {
  const model = createModel({ meta: { name: "Sơ đồ <demo> & test" } });
  addNode(model, { id: "a", type: "terminator", x: 40, y: 40, label: "Bắt đầu <b>" });
  addNode(model, { id: "b", type: "decision", x: 280, y: 40, label: "Hợp lệ?" });
  const edge = addEdge(model, "a", "b", { label: "kiểm tra" });
  edge.routing = "orthogonal";
  return model;
}

test("EXPORT_FORMATS lists all supported formats", () => {
  assert.deepEqual(EXPORT_FORMATS, ["svg", "png", "pdf", "json", "jsonGz"]);
  assert.equal(sanitizeFilename("Sơ đồ <demo> & test"), "Sơ_đồ_demo_&_test");
  assert.equal(sanitizeFilename("", "fallback"), "fallback");
});

test("diagramSvgText builds a standalone SVG with escaped labels and background", () => {
  const model = sampleModel();
  const { svg, width, height } = diagramSvgText(model, { background: "#ffffff", padding: 32 });
  assert.equal(svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\""), true);
  assert.equal(svg.includes(`width="${width}"`), true);
  assert.equal(svg.includes(`height="${height}"`), true);
  assert.equal(svg.includes("Bắt đầu &lt;b&gt;"), true);
  assert.equal(svg.includes('fill="#ffffff"'), true);
  assert.equal(svg.includes("data-node-id"), false, "export SVG omits interactive hooks");
  assert.equal(svg.includes("Hợp lệ?"), true);
  assert.equal(width > 200 && height > 100, true);

  const transparent = diagramSvgText(model, { background: "transparent" });
  assert.equal(transparent.svg.includes('fill="transparent"'), false);
});

test("diagramSvgText rejects empty diagrams with empty_svg", () => {
  assert.throws(() => diagramSvgText(createModel()), { code: "empty_svg" });
});

test("buildScene includes interactive hooks only for the editor", () => {
  const model = sampleModel();
  const editorScene = buildScene(model, { interactive: true, background: "transparent", padding: 40 });
  assert.equal(sceneHasContent(editorScene), true);
  const svg = sceneToSvgString(editorScene);
  assert.equal(svg.includes("data-node-id"), true);
  assert.equal(svg.includes("data-edge-id"), true);
  assert.throws(() => sceneToSvgString(null), { code: "empty_svg" });
  assert.equal(sceneHasContent(null), false);
  assert.equal(sceneHasContent(buildScene(createModel())), false);
});

test("buildProjectExport wraps the model with format metadata", () => {
  const model = sampleModel();
  const exported = buildProjectExport(model);
  assert.equal(exported.format, "usad.diagram/v1");
  assert.equal(exported.app, "USaD Diagram Studio");
  assert.equal(Number.isFinite(Date.parse(exported.exportedAt)), true);
  assert.equal(exported.model.format, "usad.diagram/v1");
  assert.equal(exported.model.meta.name, "Sơ đồ <demo> & test");
  assert.equal(exported.model.meta.category, "general");
  assert.equal(exported.model.nodes.length, 2);
  assert.equal(exported.model.edges.length, 1);
  assert.equal(exported.model.settings.grid, true);

  const parsed = JSON.parse(projectJsonText(model));
  assert.equal(parsed.model.nodes[0].id, "a");
});

test("parseDiagramText accepts both wrapped exports and bare models and sanitizes", () => {
  const model = sampleModel();
  const fromExport = parseDiagramText(projectJsonText(model));
  assert.equal(fromExport.nodes.length, 2);
  assert.equal(fromExport.edges.length, 1);
  assert.equal(fromExport.nodes[0].type, "terminator");
  assert.equal(fromExport.edges[0].routing, "orthogonal");

  const bare = parseDiagramText(JSON.stringify({ nodes: [{ id: "x", type: "nope" }], edges: [] }));
  assert.equal(bare.nodes.length, 1);
  assert.equal(bare.nodes[0].type, "rect");

  assert.throws(() => parseDiagramText("{not json"), { code: "invalid_file" });
  assert.throws(() => parseDiagramText("null"), { code: "invalid_file" });
  assert.throws(() => parseDiagramText(JSON.stringify({ nodes: "x", edges: [] })), { code: "invalid_file" });
});

test("gzip project exports round-trip through parseDiagramBytes", async () => {
  const model = buildTemplate("network", "en");
  const bytes = await projectGzipBytes(model);
  assert.equal(bytes instanceof Uint8Array, true);
  assert.equal(bytes[0], 0x1f);
  assert.equal(bytes[1], 0x8b);
  const parsed = await parseDiagramBytes(bytes);
  assert.equal(parsed.nodes.length, model.nodes.length);
  assert.equal(parsed.edges.length, model.edges.length);
  assert.equal(parsed.meta.name, model.meta.name);

  const plain = await parseDiagramBytes(new TextEncoder().encode(projectJsonText(model)));
  assert.equal(plain.nodes.length, model.nodes.length);
});

test("every registered shape renders into an exported SVG", () => {
  const model = createModel({ meta: { name: "All shapes" } });
  SHAPE_IDS.forEach((type, index) => {
    addNode(model, { id: `n_${type}`, type, x: (index % 6) * 210, y: Math.floor(index / 6) * 150, label: type });
  });
  const { svg } = diagramSvgText(model, { background: "#ffffff", padding: 20 });
  for (const type of SHAPE_IDS) assert.equal(svg.includes(`data-type="${type}"`) || svg.includes(type), true, type);
  const scene = buildScene(model, { interactive: true, background: "transparent", padding: 20 });
  assert.equal(sceneHasContent(scene), true);
  assert.equal(sceneToSvgString(scene).includes("data-node-id"), true);
});
