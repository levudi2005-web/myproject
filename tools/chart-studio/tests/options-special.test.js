import test from "node:test";
import assert from "node:assert/strict";
import { buildChartOption } from "../js/chart/options.js";
import { createTable, createColumn, createChartSpec } from "../js/model.js";

const table = createTable(
  "Sales",
  [
    createColumn("Month", "category", "c_m"),
    createColumn("Region", "category", "c_r"),
    createColumn("Sales", "decimal", "c_s"),
    createColumn("Profit", "decimal", "c_p"),
    createColumn("Start", "date", "c_start"),
    createColumn("End", "date", "c_end"),
    createColumn("Open", "decimal", "c_o"),
    createColumn("High", "decimal", "c_h"),
    createColumn("Low", "decimal", "c_l"),
    createColumn("Close", "decimal", "c_c")
  ],
  [
    ["Jan", "North", 100, 30, "2024-01-01", "2024-01-20", 10, 14, 9, 13],
    ["Jan", "South", 80, 20, "2024-01-10", "2024-02-05", 13, 15, 11, 12],
    ["Feb", "North", 150, 45, "2024-02-01", "2024-02-18", 12, 16, 11, 15],
    ["Feb", "South", 120, 35, "2024-02-05", "2024-03-01", 15, 17, 14, 16]
  ],
  "t1"
);

const spec = (type, mapping, extra = {}) => createChartSpec({ type, tableId: "t1", mapping, aggregation: "sum", ...extra });
const opts = { theme: "light", text: {} };

test("statistical and flow charts build real options", () => {
  const histogramOption = buildChartOption(table, spec("histogram", { x: "c_s", y: [] }), opts);
  assert.equal(histogramOption.series[0].type, "bar");
  assert.equal(histogramOption.xAxis.data.length, 12);
  const boxplot = buildChartOption(table, spec("boxplot", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(boxplot.series[0].type, "boxplot");
  assert.equal(boxplot.series[0].data.length, 2);
  const heatmap = buildChartOption(table, spec("heatmap", { x: "c_m", y: [{ col: "c_s", kind: "bar" }], series: "c_r" }), opts);
  assert.equal(heatmap.series[0].type, "heatmap");
  assert.ok(heatmap.visualMap);
  const sunburst = buildChartOption(table, spec("sunburst", { x: "c_m", y: [{ col: "c_s", kind: "bar" }], series: "c_r" }), opts);
  assert.equal(sunburst.series[0].type, "sunburst");
  assert.ok(sunburst.series[0].data[0].children.length);
  const sankey = buildChartOption(table, spec("sankey", { x: "c_r", y: [{ col: "c_s", kind: "bar" }], series: "c_m" }), opts);
  assert.equal(sankey.series[0].type, "sankey");
  assert.ok(sankey.series[0].links.length >= 2);
  assert.equal(buildChartOption(table, spec("graph", { x: "c_r", y: [{ col: "c_s", kind: "bar" }], series: "c_m" }), opts).series[0].type, "graph");
  assert.equal(buildChartOption(table, spec("tree", { x: "c_r", y: [{ col: "c_s", kind: "bar" }], series: "c_m" }), opts).series[0].type, "tree");
  assert.equal(buildChartOption(table, spec("parallel", { y: [{ col: "c_s", kind: "bar" }, { col: "c_p", kind: "bar" }] }), opts).series[0].type, "parallel");
});

test("special charts: waterfall, progress, bullet, correlation, gantt, calendar, candlestick", () => {
  const waterfall = buildChartOption(table, spec("waterfall", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(waterfall.series.length, 3);
  const progress = buildChartOption(table, spec("progress", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(progress.series[0].showBackground, true);
  const bullet = buildChartOption(table, spec("bullet", { x: "c_m", y: [{ col: "c_s", kind: "bar" }, { col: "c_p", kind: "bar" }] }), opts);
  assert.equal(bullet.series.length, 2);
  const corr = buildChartOption(table, spec("correlation", { y: [{ col: "c_s", kind: "bar" }, { col: "c_p", kind: "bar" }] }), opts);
  assert.equal(corr.series[0].type, "heatmap");
  assert.equal(corr.series[0].data.length, 4);
  const gantt = buildChartOption(table, spec("gantt", { x: "c_r", y: [{ col: "c_start", kind: "bar" }, { col: "c_end", kind: "bar" }] }), opts);
  assert.equal(gantt.series[0].type, "custom");
  const calendar = buildChartOption(table, spec("calendar", { x: "c_start", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(calendar.series[0].coordinateSystem, "calendar");
  const candle = buildChartOption(
    table,
    spec("candlestick", { x: "c_m", y: [{ col: "c_o", kind: "bar" }, { col: "c_h", kind: "bar" }, { col: "c_l", kind: "bar" }, { col: "c_c", kind: "bar" }] }),
    opts
  );
  assert.equal(candle.series.length, 1);
  assert.equal(candle.series[0].type, "candlestick");
});

test("missing required fields return a placeholder instead of throwing", () => {
  const empty = buildChartOption(table, spec("bar", { x: null, y: [] }), opts);
  assert.equal(empty.series.length, 0);
  assert.ok(empty.graphic);
  const heatmap = buildChartOption(table, spec("heatmap", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }), opts);
  assert.equal(heatmap.series.length, 0);
  assert.ok(buildChartOption(table, spec("sankey", { x: "c_r", y: [{ col: "c_s", kind: "bar" }] }), opts).graphic);
  assert.ok(buildChartOption(null, spec("bar", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }), opts).graphic);
});

test("dark theme and palettes are applied", () => {
  const option = buildChartOption(table, spec("bar", { x: "c_m", y: [{ col: "c_s", kind: "bar" }] }, { options: { palette: "ocean" } }), { theme: "dark", text: {} });
  assert.equal(option.textStyle.color, "#dfe7f5");
  assert.equal(option.color[0], "#0f766e");
});
