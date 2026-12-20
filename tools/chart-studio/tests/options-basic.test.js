import test from "node:test";
import assert from "node:assert/strict";
import { buildChartOption, CHART_TYPES, PALETTES, chartTypeMeta } from "../js/chart/options.js";
import { createTable, createColumn, createChartSpec } from "../js/model.js";

const table = createTable(
  "Sales",
  [
    createColumn("Month", "category", "c_m"),
    createColumn("Region", "category", "c_r"),
    createColumn("Sales", "decimal", "c_s"),
    createColumn("Profit", "decimal", "c_p"),
    createColumn("Start", "date", "c_start"),
    createColumn("End", "date", "c_end")
  ],
  [
    ["Jan", "North", 100, 30, "2024-01-01", "2024-01-20"],
    ["Jan", "South", 80, 20, "2024-01-10", "2024-02-05"],
    ["Feb", "North", 150, 45, "2024-02-01", "2024-02-18"],
    ["Feb", "South", 120, 35, "2024-02-05", "2024-03-01"]
  ],
  "t1"
);

const spec = (type, mapping, extra = {}) => createChartSpec({ type, tableId: "t1", mapping, aggregation: "sum", ...extra });
const opts = { theme: "light", text: {} };

test("chart type registry covers all requested families", () => {
  assert.ok(CHART_TYPES.length >= 25);
  for (const id of ["bar", "line", "pie", "scatter", "histogram", "heatmap", "treemap", "sankey", "combo", "gauge"]) {
    assert.ok(CHART_TYPES.some((item) => item.id === id), id);
  }
  assert.ok(PALETTES.usad.length >= 6);
  assert.equal(chartTypeMeta("unknown").id, "bar");
});

test("cartesian charts build series, axes and stacking", () => {
  const bar = buildChartOption(table, spec("bar", { x: "c_m", y: [{ col: "c_s", kind: "bar" }, { col: "c_p", kind: "bar" }] }), opts);
  assert.equal(bar.series.length, 2);
  assert.deepEqual(bar.xAxis.data, ["Jan", "Feb"]);
  assert.deepEqual(bar.series[0].data, [180, 270]);
  const stacked = buildChartOption(table, spec("barStacked", { x: "c_m", y: [{ col: "c_s", kind: "bar" }, { col: "c_p", kind: "bar" }] }), opts);
  assert.equal(stacked.series[0].stack, "total");
  const grouped = buildChartOption(table, spec("bar", { x: "c_m", y: [{ col: "c_s", kind: "bar" }], series: "c_r" }), opts);
  assert.equal(grouped.series.length, 2);
  assert.deepEqual(grouped.series.map((s) => s.name), ["North", "South"]);
  const smooth = buildChartOption(table, spec("lineSmooth", { x: "c_m", y: [{ col: "c_s", kind: "line" }] }), opts);
  assert.equal(smooth.series[0].type, "line");
  assert.equal(smooth.series[0].smooth, true);
  const area = buildChartOption(table, spec("areaStacked", { x: "c_m", y: [{ col: "c_s", kind: "area" }] }), opts);
  assert.ok(area.series[0].areaStyle);
  assert.equal(area.series[0].stack, "total");
  const horizontal = buildChartOption(table, spec("barH", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(horizontal.yAxis.type, "category");
});

test("combo chart supports mixed kinds and a right axis", () => {
  const combo = buildChartOption(table, spec("combo", { x: "c_m", y: [{ col: "c_s", kind: "bar", axis: "left" }, { col: "c_p", kind: "line", axis: "right" }] }), opts);
  assert.equal(combo.series.length, 2);
  assert.equal(combo.series[0].type, "bar");
  assert.equal(combo.series[1].type, "line");
  assert.equal(combo.series[1].yAxisIndex, 1);
  assert.ok(Array.isArray(combo.yAxis));
});

test("category charts build pie, doughnut, funnel, treemap and gauge", () => {
  const pie = buildChartOption(table, spec("pie", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(pie.series[0].type, "pie");
  assert.equal(pie.series[0].data.length, 2);
  assert.equal(pie.series[0].data[0].value, 250);
  const doughnut = buildChartOption(table, spec("doughnut", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.deepEqual(doughnut.series[0].radius, ["42%", "68%"]);
  assert.equal(buildChartOption(table, spec("funnel", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts).series[0].type, "funnel");
  assert.equal(buildChartOption(table, spec("treemap", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts).series[0].type, "treemap");
  assert.equal(buildChartOption(table, spec("gauge", { y: [{ col: "c_s", kind: "bar" }] }), opts).series[0].type, "gauge");
});

test("xy charts build scatter, bubble and regression", () => {
  const scatter = buildChartOption(table, spec("scatter", { x: "c_s", y: [{ col: "c_p", kind: "scatter" }] }), opts);
  assert.equal(scatter.series[0].type, "scatter");
  assert.equal(scatter.series[0].data.length, 4);
  const bubble = buildChartOption(table, spec("bubble", { x: "c_s", y: [{ col: "c_p", kind: "scatter" }], size: "c_s" }), opts);
  assert.equal(bubble.series[0].data[0].length, 3);
  const regression = buildChartOption(table, spec("regression", { x: "c_s", y: [{ col: "c_p", kind: "scatter" }] }), opts);
  assert.equal(regression.series.length, 2);
  assert.ok(regression.series[1].name.includes("R²"));
});
