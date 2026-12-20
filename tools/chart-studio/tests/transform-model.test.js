import test from "node:test";
import assert from "node:assert/strict";
import {
  filterTable, sortTableRows, groupAggregate, pivotTable, unpivotTable, joinTables, calculateColumn, convertColumnType, coerceValue, distinctValues, matchesFilter
} from "../js/data/transform.js";
import { sanitizeProject, createProjectData, createTable, createColumn, activeTable, activeChart } from "../js/model.js";

function sampleTable() {
  return createTable(
    "Sample",
    [createColumn("Region", "category", "c_r"), createColumn("Month", "category", "c_m"), createColumn("Sales", "decimal", "c_s"), createColumn("Units", "integer", "c_u")],
    [
      ["North", "Jan", 100, 10],
      ["North", "Feb", 150, 15],
      ["South", "Jan", 80, 8],
      ["South", "Feb", 120, 12],
      ["South", "Feb", 30, 3]
    ],
    "t1"
  );
}

test("filterTable and sortTableRows", () => {
  const table = sampleTable();
  const filtered = filterTable(table, [{ col: "c_r", op: "eq", value: "North" }]);
  assert.equal(filtered.rows.length, 2);
  const sorted = sortTableRows(table, [{ col: "c_s", dir: "desc" }]);
  assert.equal(sorted[0][2], 150);
  assert.equal(matchesFilter("Hello", "contains", "ell"), true);
  assert.equal(matchesFilter(10, "gt", "9"), true);
  assert.equal(matchesFilter(null, "isEmpty", ""), true);
});

test("groupAggregate produces grouped summaries", () => {
  const table = sampleTable();
  const result = groupAggregate(table, {
    groupCols: ["c_r"],
    aggs: [{ col: "c_s", fn: "sum", as: "Total" }, { col: "c_s", fn: "avg", as: "Average" }, { col: "", fn: "count", as: "Rows" }]
  });
  assert.deepEqual(result.columns.map((c) => c.name), ["Region", "Total", "Average", "Rows"]);
  const north = result.rows.find((row) => row[0] === "North");
  assert.equal(north[1], 250);
  assert.equal(north[2], 125);
  assert.equal(north[3], 2);
  const overall = groupAggregate(table, { groupCols: [], aggs: [{ col: "c_s", fn: "sum", as: "Total" }] });
  assert.equal(overall.rows[0][0], 480);
});

test("pivotTable, unpivotTable and joinTables", () => {
  const table = sampleTable();
  const pivot = pivotTable(table, { rowCol: "c_r", colCol: "c_m", valueCol: "c_s", agg: "sum" });
  assert.deepEqual(pivot.columns.slice(1).map((c) => c.name), ["Jan", "Feb"]);
  assert.deepEqual(pivot.rows[0], ["North", 100, 150]);
  assert.deepEqual(pivot.rows[1], ["South", 80, 150]);
  const unpivot = unpivotTable(table, { idCols: ["c_r"], valueCols: ["c_s", "c_u"] });
  assert.equal(unpivot.rows.length, table.rows.length * 2);
  assert.equal(unpivot.columns.at(-2).name, "Variable");
  const regions = createTable("Regions", [createColumn("Region", "category", "r1"), createColumn("Manager", "text", "r2")], [["North", "Ana"], ["South", "Binh"], ["East", "Chi"]], "t2");
  const joined = joinTables(table, regions, { leftKey: "c_r", rightKey: "r1", how: "left" });
  assert.equal(joined.rows.length, 5);
  assert.ok(joined.columns.some((c) => c.name === "Manager"));
  assert.equal(joined.rows[0].at(-1), "Ana");
});

test("calculateColumn and convertColumnType", () => {
  const table = sampleTable();
  const { table: next, column } = calculateColumn(table, { name: "Unit price", type: "decimal", formula: "Sales / Units" });
  assert.equal(next.columns.length, 5);
  assert.equal(next.rows[0][4], 10);
  assert.equal(next.rows[4][4], 10);
  assert.equal(column.name, "Unit price");
  const converted = convertColumnType(table, "c_s", "text");
  assert.equal(typeof converted.rows[0][2], "string");
  assert.equal(coerceValue("1,234.5", "decimal"), 1234.5);
  assert.equal(coerceValue("15%", "percentage"), 15);
  assert.equal(coerceValue("2024-03-05", "date"), "2024-03-05");
  assert.equal(coerceValue(1, "boolean"), true);
  assert.equal(coerceValue(0, "boolean"), false);
  assert.equal(convertColumnType(table, "c_u", "boolean").rows[0][3], null);
  assert.deepEqual(distinctValues(table, "c_m"), ["Jan", "Feb"]);
});

test("sanitizeProject rejects malformed data and preserves valid content", () => {
  const fresh = createProjectData("Test");
  assert.ok(activeTable(fresh));
  assert.ok(activeChart(fresh));
  const project = sanitizeProject({
    meta: { name: "P" },
    tables: [{ id: "t1", name: "T", columns: [{ id: "a", name: "A", type: "decimal" }], rows: [["1"], ["<script>"], [{}]] }],
    charts: [{ id: "ch1", type: "bar", tableId: "t1", mapping: { x: "a", y: [{ col: "a", kind: "bar" }] }, options: { palette: "ocean" } }],
    dashboards: [{ id: "d1", widgets: [{ type: "chart", x: 0, y: 0, w: 6, h: 4, config: { chartId: "ch1" } }, { type: "evil" }] }]
  });
  assert.equal(project.meta.name, "P");
  assert.equal(project.tables[0].rows[1][0], null);
  assert.equal(project.charts[0].options.palette, "ocean");
  assert.equal(project.dashboards[0].widgets.length, 1);
  const weird = sanitizeProject({ tables: "x", charts: 5, dashboards: null });
  assert.ok(weird.tables.length >= 1);
  assert.ok(weird.charts.length >= 1);
  assert.ok(weird.dashboards.length >= 1);
});
