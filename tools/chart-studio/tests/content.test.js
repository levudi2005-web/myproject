import test from "node:test";
import assert from "node:assert/strict";
import { getTemplateList, buildChartTemplate } from "../js/templates.js";
import { getDatasetList, buildSampleDataset } from "../js/datasets.js";
import { PALETTES, CHART_TYPE_IDS } from "../js/chart/options.js";
import { sanitizeProject } from "../js/model.js";

test("template catalog includes the new domain dashboards and builds valid projects", () => {
  const list = getTemplateList();
  assert.equal(list.length >= 15, true);
  for (const id of ["clinicDashboard", "energyOverview", "logisticsDashboard", "hrDashboard"]) {
    assert.equal(list.some((item) => item.id === id), true, id);
  }
  for (const info of list) {
    const project = buildChartTemplate(info.id);
    assert.ok(project, info.id);
    assert.equal(project.tables.length >= 1, true, `${info.id} tables`);
    const tableIds = new Set(project.tables.map((table) => table.id));
    for (const chart of project.charts) {
      assert.equal(CHART_TYPE_IDS.includes(chart.type), true, `${info.id}/${chart.id} type ${chart.type}`);
      assert.equal(tableIds.has(chart.tableId), true, `${info.id}/${chart.id} table`);
    }
    const sanitized = sanitizeProject(project);
    assert.equal(sanitized.tables.length, project.tables.length, `${info.id} sanitized tables`);
    assert.equal(sanitized.charts.length, project.charts.length, `${info.id} sanitized charts`);
  }
});

test("sample datasets are ready-to-add tables with unique ids and typed columns", () => {
  const list = getDatasetList();
  assert.equal(list.length >= 5, true);
  const ids = new Set();
  for (const info of list) {
    const table = buildSampleDataset(info.id);
    assert.ok(table, info.id);
    assert.equal(ids.has(table.id), false, `duplicate dataset table id ${table.id}`);
    ids.add(table.id);
    assert.equal(table.columns.length >= 3, true, `${info.id} columns`);
    assert.equal(table.rows.length >= 6, true, `${info.id} rows`);
    for (const row of table.rows) {
      assert.equal(row.length, table.columns.length, `${info.id} row width`);
      assert.equal(row.every((cell) => cell !== undefined), true, `${info.id} row cells`);
    }
  }
  assert.equal(buildSampleDataset("missing"), null);
});

test("all palettes provide eight valid hex colours", () => {
  for (const [id, colors] of Object.entries(PALETTES)) {
    assert.equal(colors.length >= 8, true, `${id} colour count`);
    for (const color of colors) assert.match(color, /^#[0-9a-fA-F]{6}$/, `${id} ${color}`);
  }
  for (const id of ["sunset", "forest", "corporate", "candy", "neon"]) {
    assert.equal(Boolean(PALETTES[id]), true, id);
  }
});
