import test from "node:test";
import assert from "node:assert/strict";
import { TEMPLATE_IDS, buildTemplate, findTemplate, getTemplates } from "../js/templates.js";
import { pick } from "../js/templates-core.js";
import { SHAPES } from "../js/shapes.js";
import { LAYOUT_DIRECTIONS } from "../js/layout.js";

test("template catalog exposes all documented ids in both languages", () => {
  for (const lang of ["vi", "en"]) {
    const templates = getTemplates(lang);
    assert.equal(templates.length, TEMPLATE_IDS.length);
    assert.deepEqual(templates.map((template) => template.id), TEMPLATE_IDS);
    for (const template of templates) {
      const name = pick(template.name, lang);
      const desc = pick(template.desc, lang);
      assert.equal(typeof name === "string" && name.trim().length > 0, true, `${template.id} name (${lang})`);
      assert.equal(typeof desc === "string" && desc.trim().length > 0, true, `${template.id} desc (${lang})`);
      assert.equal(["general", "flowchart", "network", "uml", "bpmn"].includes(template.category), true);
      assert.equal(typeof template.build, "function");
    }
  }
  assert.equal(findTemplate("blank", "vi").id, "blank");
  assert.equal(findTemplate("missing", "en"), null);
  assert.equal(buildTemplate("missing", "en"), null);
});

test("every non-blank template builds a valid diagram model", () => {
  for (const lang of ["vi", "en"]) {
    for (const id of TEMPLATE_IDS) {
      const template = findTemplate(id, lang);
      const model = buildTemplate(id, lang);
      assert.equal(model.format, "usad.diagram/v1");
      assert.equal(model.meta.category, template.category, `${id} meta.category mirrors template category`);
      assert.equal(typeof model.meta.name === "string" && model.meta.name.length > 0, true, `${id} meta.name`);
      assert.equal(LAYOUT_DIRECTIONS.includes(model.settings.layoutDirection), true, `${id} layout direction`);

      const nodeIds = new Set();
      for (const node of model.nodes) {
        assert.equal(SHAPES[node.type] !== undefined, true, `${id}: unknown shape ${node.type}`);
        assert.equal(nodeIds.has(node.id), false, `${id}: duplicate node id ${node.id}`);
        nodeIds.add(node.id);
        assert.equal(Number.isFinite(node.x) && Number.isFinite(node.y), true, `${id}: finite coordinates`);
        assert.equal(node.w >= 24 && node.h >= 24, true, `${id}: positive size`);
        assert.equal(node.x >= 0 && node.y >= 0, true, `${id}: ${node.id} placed inside positive origin`);
      }
      const edgeIds = new Set();
      for (const edge of model.edges) {
        assert.equal(nodeIds.has(edge.from) && nodeIds.has(edge.to), true, `${id}: dangling edge ${edge.id}`);
        assert.equal(edgeIds.has(edge.id), false, `${id}: duplicate edge id ${edge.id}`);
        edgeIds.add(edge.id);
      }
      if (id !== "blank") {
        assert.equal(model.nodes.length >= 3, true, `${id}: at least 3 nodes`);
        assert.equal(model.edges.length >= 2, true, `${id}: at least 2 edges`);
        for (const node of model.nodes) {
          assert.equal(typeof node.label === "string" && node.label.trim().length > 0, true, `${id}/${node.id} has label`);
        }
      } else {
        assert.equal(model.nodes.length, 0);
        assert.equal(model.edges.length, 0);
      }
    }
  }
});

test("templates localize labels while keeping ids and topology stable", () => {
  const viModel = buildTemplate("flowchart", "vi");
  const enModel = buildTemplate("flowchart", "en");
  assert.notEqual(viModel.meta.name, enModel.meta.name);
  assert.deepEqual(viModel.nodes.map((node) => node.id), enModel.nodes.map((node) => node.id));
  assert.deepEqual(viModel.edges.map((edge) => edge.id), enModel.edges.map((edge) => edge.id));
  assert.deepEqual(viModel.nodes.map((node) => node.type), enModel.nodes.map((node) => node.type));
  assert.notDeepEqual(viModel.nodes.map((node) => node.label), enModel.nodes.map((node) => node.label));
});

test("templates build fresh models that do not share references", () => {
  const first = buildTemplate("mindmap", "vi");
  const second = buildTemplate("mindmap", "vi");
  assert.notEqual(first, second);
  assert.notEqual(first.nodes, second.nodes);
  assert.notEqual(first.nodes[0], second.nodes[0]);
  first.nodes[0].label = "changed";
  first.nodes.push({});
  assert.notEqual(second.nodes[0].label, "changed");
  assert.notEqual(first.nodes.length, second.nodes.length);
});
