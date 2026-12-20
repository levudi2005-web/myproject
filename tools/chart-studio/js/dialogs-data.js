// Chart Studio data dialogs: cleaning, transformations, statistics and widgets.

import { el, clear, openModal, notify } from "../../_shared/js/ui.js";
import { t, messageFrom } from "./i18n.js";
import { COLUMN_TYPES, AGGREGATIONS, tableById, columnIndex } from "./model.js";
import {
  cleanTrim, cleanRemoveEmptyRows, cleanRemoveEmptyColumns, cleanRemoveDuplicates, cleanReplace, cleanNormalizeText,
  cleanFillMissing, cleanSplitColumn, cleanMergeColumns, cleanParseNumbers, cleanParseDates, cleanConvertType
} from "./data/clean.js";
import { groupAggregate, pivotTable, unpivotTable, joinTables, calculateColumn } from "./data/transform.js";
import { mean, median, mode, variance, stddev, quartiles, correlation, covariance, linearRegression, min, max, range, sum, numericValues, formatNumber } from "./data/stats.js";
import { testFormula } from "./data/formula.js";

function field(labelKey, control) {
  return el("label", { class: "field" }, [el("span", { class: "field-label", text: t(labelKey) }), control]);
}

function previewTable(columns, rows, maxRows = 5) {
  const tableEl = el("table", { class: "dash-table" });
  const head = el("tr");
  columns.slice(0, 10).forEach((column) => head.appendChild(el("th", { text: column.name || column })));
  tableEl.appendChild(head);
  rows.slice(0, maxRows).forEach((row) => {
    const tr = el("tr");
    row.slice(0, 10).forEach((value) => tr.appendChild(el("td", { text: value === null || value === undefined ? "" : String(value) })));
    tableEl.appendChild(tr);
  });
  return el("div", { class: "import-preview" }, [tableEl]);
}

export async function openCleanDialog({ store }) {
  const table = store.table();
  if (!table) return false;
  const ops = ["trim", "emptyRows", "emptyCols", "duplicates", "replace", "normalize", "fill", "split", "merge", "parseNumbers", "parseDates", "convertType"];
  const p = { column: table.columns[0].id, columns: [], find: "", replace: "", matchCase: false, wholeCell: false, mode: "lower", method: "value", value: "", delimiter: ",", names: "", separator: " ", name: "Merged", toType: table.columns[0].type };
  const summary = el("p", { class: "field-help", dataset: { testid: "clean-summary" } });
  const opSelect = el("select", { class: "select-input", dataset: { testid: "clean-op" } });
  for (const op of ops) opSelect.appendChild(el("option", { value: op, text: t(`clean.${op}`) }));
  const paramsHost = el("div");
  const compute = () => {
    switch (opSelect.value) {
      case "trim": return cleanTrim(table, { columns: p.columns });
      case "emptyRows": return cleanRemoveEmptyRows(table);
      case "emptyCols": return cleanRemoveEmptyColumns(table);
      case "duplicates": return cleanRemoveDuplicates(table, { columns: p.columns });
      case "replace": return cleanReplace(table, { column: p.column, find: p.find, replace: p.replace, matchCase: p.matchCase, wholeCell: p.wholeCell });
      case "normalize": return cleanNormalizeText(table, { column: p.column, mode: p.mode });
      case "fill": return cleanFillMissing(table, { column: p.column, method: p.method, value: p.value });
      case "split": return cleanSplitColumn(table, { column: p.column, delimiter: p.delimiter, names: p.names.split(",").map((s) => s.trim()).filter(Boolean) });
      case "merge": return cleanMergeColumns(table, { columns: p.columns, separator: p.separator, name: p.name });
      case "parseNumbers": return cleanParseNumbers(table, { column: p.column });
      case "parseDates": return cleanParseDates(table, { column: p.column });
      case "convertType": return cleanConvertType(table, { column: p.column, type: p.toType });
      default: return { table, changed: 0 };
    }
  };
  const updateSummary = () => {
    try {
      const r = compute();
      summary.textContent = t("clean.summary", { changed: r.changed, rows: r.table.rows.length, columns: r.table.columns.length });
    } catch (error) { summary.textContent = messageFrom(error); }
  };
  const textInput = (placeholder, key, testid) => {
    const input = el("input", { type: "text", class: "text-input", value: p[key] || "", placeholder, dataset: testid ? { testid } : {} });
    input.addEventListener("input", () => { p[key] = input.value; updateSummary(); });
    return input;
  };
  const selectFor = (options, key, onChange = updateSummary, testid) => {
    const select = el("select", { class: "select-input", dataset: testid ? { testid } : {} });
    for (const option of options) select.appendChild(el("option", { value: String(option.value), text: option.label, selected: String(option.value) === String(p[key]) }));
    select.addEventListener("change", () => { p[key] = select.value; onChange(); });
    return select;
  };
  const multiColumns = () => {
    const select = el("select", { class: "select-input", multiple: true, size: 4, dataset: { testid: "clean-columns" } });
    for (const column of table.columns) select.appendChild(el("option", { value: column.id, text: column.name }));
    select.addEventListener("change", () => { p.columns = [...select.selectedOptions].map((option) => option.value); updateSummary(); });
    return select;
  };
  const checkField = (labelKey, key) => {
    const box = el("input", { type: "checkbox" });
    box.addEventListener("change", () => { p[key] = box.checked; updateSummary(); });
    return el("label", { class: "checkbox-field" }, [box, el("span", { text: t(labelKey) })]);
  };
  const buildParams = () => {
    clear(paramsHost);
    const op = opSelect.value;
    p.columns = [];
    if (["replace", "normalize", "fill", "split", "parseNumbers", "parseDates", "convertType"].includes(op)) {
      paramsHost.appendChild(field("clean.column", selectFor(table.columns.map((column) => ({ value: column.id, label: column.name })), "column", () => {
        if (op === "convertType") p.toType = table.columns.find((item) => item.id === p.column)?.type || "text";
        updateSummary();
      }, "clean-column")));
    }
    if (["trim", "duplicates", "merge"].includes(op)) paramsHost.appendChild(field("clean.columnsMulti", multiColumns()));
    if (op === "replace") paramsHost.append(field("clean.find", textInput("...", "find", "clean-find")), field("clean.replaceWith", textInput("...", "replace", "clean-replace")), checkField("clean.matchCase", "matchCase"), checkField("clean.wholeCell", "wholeCell"));
    if (op === "normalize") paramsHost.appendChild(field("clean.mode", selectFor([{ value: "lower", label: "lowercase" }, { value: "upper", label: "UPPERCASE" }, { value: "title", label: "Title Case" }], "mode")));
    if (op === "fill") {
      const valueField = field("clean.value", textInput("...", "value", "clean-fill-value"));
      paramsHost.appendChild(field("clean.method", selectFor([{ value: "value", label: t("clean.fillValue") }, { value: "mean", label: "mean" }, { value: "median", label: "median" }, { value: "mode", label: "mode" }, { value: "drop", label: t("clean.dropRows") }], "method", () => { valueField.hidden = p.method !== "value"; updateSummary(); })));
      paramsHost.appendChild(valueField);
    }
    if (op === "split") paramsHost.append(field("clean.delimiter", textInput(",", "delimiter", "clean-delimiter")), field("clean.newNames", textInput("A, B, C", "names")));
    if (op === "merge") paramsHost.append(field("clean.separator", textInput(" ", "separator")), field("clean.newColumn", textInput("Merged", "name")));
    if (op === "convertType") paramsHost.appendChild(field("clean.toType", selectFor(COLUMN_TYPES.map((type) => ({ value: type, label: t(`dtype.${type}`) })), "toType", updateSummary, "clean-to-type")));
    updateSummary();
  };
  opSelect.addEventListener("change", buildParams);
  buildParams();
  const content = el("div", { class: "clean-dialog" }, [el("p", { class: "field-help", text: t("clean.hint") }), field("clean.operation", opSelect), paramsHost, summary]);
  const result = await openModal({
    title: t("clean.title"),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("clean.apply"),
        kind: "primary",
        testId: "clean-apply",
        onClick: () => {
          try {
            store.replaceTable(compute().table, { tableId: table.id });
            notify(t("msg.applied"), { kind: "success", timeout: 2200 });
            return { action: "applied" };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      }
    ]
  });
  return Boolean(result && result.action === "applied");
}

export async function openTransformDialog({ store, kind }) {
  const table = store.table();
  if (!table) return false;
  const cols = table.columns.map((c) => ({ value: c.id, label: c.name }));
  const aggs = ["sum", "avg", "count", "min", "max", "median", "distinct"].map((f) => ({ value: f, label: f }));
  const select = (options, value, testid) => {
    const s = el("select", { class: "select-input", dataset: { testid } });
    for (const o of options) s.appendChild(el("option", { value: String(o.value), text: o.label, selected: String(o.value) === String(value) }));
    return s;
  };
  const multi = (options, testid) => {
    const s = el("select", { class: "select-input", multiple: true, size: 4, dataset: { testid } });
    for (const o of options) s.appendChild(el("option", { value: String(o.value), text: o.label }));
    return s;
  };
  const input = (value, placeholder, testid) => el("input", { type: "text", class: "text-input", value, placeholder, dataset: { testid } });
  const paramsHost = el("div");
  const previewHost = el("div");
  const info = el("p", { class: "field-help", dataset: { testid: "transform-info" } });
  const f = {};
  const values = (s) => [...s.selectedOptions].map((o) => o.value);
  const compute = () => {
    if (kind === "group") return groupAggregate(table, { groupCols: values(f.groups), aggs: [{ col: f.col.value, fn: f.fn.value, as: `${f.fn.value} of ${table.columns.find((c) => c.id === f.col.value)?.name || ""}` }] });
    if (kind === "pivot") return pivotTable(table, { rowCol: f.row.value, colCol: f.col.value, valueCol: f.value.value, agg: f.fn.value });
    if (kind === "unpivot") return unpivotTable(table, { idCols: values(f.ids), valueCols: values(f.values) });
    if (kind === "join") {
      const right = store.model.tables.find((t) => t.id === f.right.value);
      if (!right) throw Object.assign(new Error("join_keys_required"), { code: "join_keys_required" });
      return joinTables(table, right, { leftKey: f.leftKey.value, rightKey: f.rightKey.value, how: f.how.value });
    }
    if (kind === "formula") {
      const test = testFormula(f.formula.value, table.columns, table.rows.slice(0, 3).map((row) => Object.fromEntries(table.columns.map((c, i) => [c.id, row[i]]))));
      if (!test.ok) throw Object.assign(new Error(test.code || "formula_error"), { code: test.code || "formula_error" });
      return calculateColumn(table, { name: f.name.value || "Calculated", type: f.type.value, formula: f.formula.value }).table;
    }
    return null;
  };
  const refresh = () => {
    clear(previewHost);
    try {
      const result = compute();
      if (!result) return;
      info.textContent = t("transform.preview", { rows: result.rows.length, columns: result.columns.length });
      previewHost.appendChild(previewTable(result.columns, result.rows, 5));
    } catch (error) {
      info.textContent = messageFrom(error);
    }
  };
  const refreshRight = () => {
    if (kind !== "join") return;
    const right = store.model.tables.find((item) => item.id === f.right.value);
    clear(f.rightKey);
    for (const column of right?.columns || []) f.rightKey.appendChild(el("option", { value: column.id, text: column.name }));
  };
  if (kind === "group") {
    f.groups = multi(cols, "group-columns");
    if (f.groups.options.length) f.groups.options[0].selected = true;
    f.col = select(cols, table.columns[table.columns.length - 1].id, "group-aggregate-col");
    f.fn = select(aggs, "sum", "group-aggregate-fn");
    paramsHost.append(field("transform.groupBy", f.groups), field("transform.aggregateColumn", f.col), field("transform.aggregateFunction", f.fn));
  } else if (kind === "pivot") {
    f.row = select(cols, table.columns[0].id, "pivot-row");
    f.col = select(cols, table.columns[1]?.id || table.columns[0].id, "pivot-col");
    f.value = select(cols, table.columns[table.columns.length - 1].id, "pivot-value");
    f.fn = select(aggs, "sum", "pivot-agg");
    paramsHost.append(field("transform.pivotRow", f.row), field("transform.pivotColumn", f.col), field("transform.pivotValue", f.value), field("transform.aggregateFunction", f.fn));
  } else if (kind === "unpivot") {
    f.ids = multi(cols, "unpivot-ids");
    f.values = multi(cols, "unpivot-values");
    if (f.values.options.length) [...f.values.options].forEach((o, i) => { o.selected = i === f.values.options.length - 1; });
    paramsHost.append(field("transform.unpivotIds", f.ids), field("transform.unpivotValues", f.values));
  } else if (kind === "join") {
    const others = store.model.tables.filter((item) => item.id !== table.id);
    f.right = select(others.map((t) => ({ value: t.id, label: t.name })), others[0]?.id || "", "join-right");
    f.leftKey = select(cols, table.columns[0].id, "join-left-key");
    f.rightKey = el("select", { class: "select-input", dataset: { testid: "join-right-key" } });
    f.how = select([{ value: "inner", label: "inner" }, { value: "left", label: "left" }], "inner", "join-how");
    f.right.addEventListener("change", () => { refreshRight(); refresh(); });
    paramsHost.append(field("transform.joinRight", f.right), field("transform.joinLeftKey", f.leftKey), field("transform.joinRightKey", f.rightKey), field("transform.joinHow", f.how));
    refreshRight();
  } else if (kind === "formula") {
    f.name = input("", t("transform.formulaName"), "formula-name");
    f.type = select(["integer", "decimal", "text", "boolean"].map((type) => ({ value: type, label: t(`dtype.${type}`) })), "decimal", "formula-type");
    f.formula = el("textarea", { class: "text-input text-area text-mono", rows: 3, placeholder: "Sales / Units", dataset: { testid: "formula-source" } });
    f.formula.addEventListener("input", refresh);
    f.name.addEventListener("input", refresh);
    paramsHost.append(field("transform.formulaName", f.name), field("transform.formulaType", f.type), field("transform.formulaSource", f.formula));
  }
  paramsHost.addEventListener("change", refresh);
  refresh();
  const titles = { group: "transform.group", pivot: "transform.pivot", unpivot: "transform.unpivot", join: "transform.join", formula: "transform.formula" };
  const content = el("div", { class: "transform-dialog" }, [
    el("p", { class: "field-help", text: t(`transform.${kind}Hint`) }),
    paramsHost,
    info,
    previewHost,
    el("p", { class: "field-help", text: t("transform.newTableHint") })
  ]);
  const result = await openModal({
    title: t(titles[kind]),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("transform.apply"),
        kind: "primary",
        testId: "transform-apply",
        onClick: () => {
          try {
            const output = compute();
            if (!output) return false;
            if (kind === "formula") store.replaceTable(output, { tableId: table.id });
            else store.addTable({ ...output, id: undefined, name: `${table.name} · ${kind}` });
            notify(t("msg.applied"), { kind: "success", timeout: 2200 });
            return { action: "applied" };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      }
    ]
  });
  return Boolean(result && result.action === "applied");
}

export async function openStatsDialog({ store }) {
  const table = store.table();
  if (!table) return false;
  const numeric = table.columns.filter((column) => ["integer", "decimal", "percentage", "currency"].includes(column.type));
  const cols = (numeric.length ? numeric : table.columns).map((column) => ({ value: column.id, label: column.name }));
  const colSelect = el("select", { class: "select-input", dataset: { testid: "stats-column" } });
  const xSelect = el("select", { class: "select-input", dataset: { testid: "stats-x" } });
  const ySelect = el("select", { class: "select-input", dataset: { testid: "stats-y" } });
  for (const list of [colSelect, xSelect, ySelect]) {
    for (const option of cols) list.appendChild(el("option", { value: option.value, text: option.label, selected: option.value === cols[0].value }));
  }
  if (cols.length > 1) [...ySelect.options].forEach((o) => { o.selected = o.value === cols[1].value; });
  const host = el("div", { class: "stats-grid", dataset: { testid: "stats-results" } });
  const fmt = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : formatNumber(v, 4));
  const card = (key, value, formula, testid) =>
    el("div", { class: "stat-card" }, [
      el("span", { class: "stat-label", text: t(`stats.${key}`) }),
      el("strong", { class: "stat-value", text: typeof value === "number" ? fmt(value) : String(value ?? "—"), dataset: testid ? { testid } : {} }),
      el("span", { class: "stat-formula", text: formula })
    ]);
  const render = () => {
    clear(host);
    const values = table.rows.map((row) => row[columnIndex(table, colSelect.value)]);
    const q = quartiles(values);
    host.append(
      card("mean", mean(values), "Σx / n"),
      card("median", median(values), "middle value"),
      card("mode", mode(values), "most frequent"),
      card("min", min(values), "smallest"),
      card("max", max(values), "largest"),
      card("range", range(values), "max − min"),
      card("variance", variance(values), "Σ(x−x̄)² / (n−1)"),
      card("stddev", stddev(values), "√variance"),
      card("q1", q.q1, "25th percentile"),
      card("q3", q.q3, "75th percentile")
    );
    const xs = table.rows.map((row) => row[columnIndex(table, xSelect.value)]);
    const ys = table.rows.map((row) => row[columnIndex(table, ySelect.value)]);
    const reg = linearRegression(xs, ys);
    host.append(
      card("correlation", correlation(xs, ys), "r = cov(x,y) / (σx·σy)", "stats-correlation"),
      card("covariance", covariance(xs, ys), "Σ(x−x̄)(y−ȳ) / (n−1)", "stats-covariance"),
      card("r2", reg ? reg.r2 : null, "1 − SSres / SStot", "stats-r2"),
      card("slope", reg ? reg.slope : null, "b in y = bx + a", "stats-slope"),
      card("intercept", reg ? reg.intercept : null, "a in y = bx + a", "stats-intercept")
    );
  };
  colSelect.addEventListener("change", render);
  xSelect.addEventListener("change", render);
  ySelect.addEventListener("change", render);
  render();
  const content = el("div", { class: "stats-dialog" }, [
    el("p", { class: "field-help", text: t("stats.hint") }),
    field("stats.column", colSelect),
    el("div", { class: "field-grid" }, [field("stats.x", xSelect), field("stats.y", ySelect)]),
    host,
    el("p", { class: "field-help", text: t("stats.note") })
  ]);
  await openModal({ title: t("stats.title"), size: "large", content, actions: [{ label: t("common.close"), kind: "primary", value: true }] });
  return true;
}

export async function openWidgetDialog({ store, widget }) {
  const cfg = { ...(widget.config || {}) };
  const model = store.model;
  const body = el("div", { class: "widget-dialog" });
  const tables = model.tables.map((item) => ({ value: item.id, label: item.name }));
  const columnsOf = (tableId) => {
    const table = tableById(model, tableId) || model.tables[0];
    return table ? table.columns.map((column) => ({ value: column.id, label: column.name })) : [];
  };
  const mkSelect = (options, value, key, testid, rerender = false) => {
    const s = el("select", { class: "select-input", dataset: { testid } });
    for (const o of options) s.appendChild(el("option", { value: String(o.value), text: o.label, selected: String(o.value) === String(value) }));
    s.addEventListener("change", () => { cfg[key] = s.value === "" ? null : s.value; if (rerender) render(); });
    return s;
  };
  const mkInput = (value, key, type, testid) => {
    const i = el("input", { type: type || "text", class: "text-input", value: value ?? "", dataset: testid ? { testid } : {} });
    i.addEventListener("input", () => { cfg[key] = type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value; });
    return i;
  };
  const mkCheck = (labelKey, key, testid) => {
    const box = el("input", { type: "checkbox", dataset: { testid } });
    box.checked = Boolean(cfg[key]);
    box.addEventListener("change", () => { cfg[key] = box.checked; });
    return el("label", { class: "checkbox-field" }, [box, el("span", { text: t(labelKey) })]);
  };
  const aggSel = ["sum", "avg", "count", "min", "max", "median", "distinct"].map((fn) => ({ value: fn, label: t(`agg.${fn}`) }));
  const render = () => {
    clear(body);
    if (widget.type === "chart") {
      body.appendChild(field("widget.chartRef", mkSelect(model.charts.map((c) => ({ value: c.id, label: c.title || c.type })), cfg.chartId || model.charts[0]?.id || "", "chartId", "widget-chart")));
    } else if (widget.type === "kpi") {
      const table = tableById(model, cfg.tableId) || model.tables[0];
      if (!cfg.tableId && table) cfg.tableId = table.id;
      if (!cfg.columnId && table) cfg.columnId = table.columns[0].id;
      const cols = columnsOf(cfg.tableId);
      body.append(
        field("widget.kpiTitle", mkInput(cfg.title || "", "title", "text", "widget-kpi-title")),
        field("widget.kpiDescription", mkInput(cfg.description || "", "description")),
        field("widget.table", mkSelect(tables, cfg.tableId || "", "tableId", "widget-table", true)),
        field("widget.column", mkSelect([{ value: "", label: t("widget.rowCount") }, ...cols], cfg.columnId || "", "columnId", "widget-column")),
        field("widget.aggregation", mkSelect(aggSel, cfg.aggregation || "sum", "aggregation", "widget-agg")),
        el("div", { class: "field-grid" }, [field("widget.prefix", mkInput(cfg.prefix || "", "prefix")), field("widget.suffix", mkInput(cfg.suffix || "", "suffix"))]),
        el("div", { class: "field-grid" }, [field("widget.decimals", mkInput(cfg.decimals ?? 0, "decimals", "number")), field("widget.target", mkInput(cfg.target, "target", "number", "widget-target"))]),
        mkCheck("widget.percent", "percentage", "widget-percentage"),
        field("widget.compareMode", mkSelect([{ value: "none", label: t("widget.compareNone") }, { value: "target", label: t("widget.compareTarget") }], cfg.compareMode || "none", "compareMode", "widget-compare")),
        field("widget.sparkCategory", mkSelect([{ value: "", label: t("chart.none") }, ...cols], cfg.sparkCategoryCol || "", "sparkCategoryCol", "widget-spark-cat")),
        field("widget.sparkValue", mkSelect([{ value: "", label: t("chart.none") }, ...cols], cfg.sparkValueCol || "", "sparkValueCol", "widget-spark-val"))
      );
    } else if (widget.type === "text") {
      const area = el("textarea", { class: "text-input text-area", rows: 4, maxlength: 2000, dataset: { testid: "widget-text" } });
      area.value = cfg.text || "";
      area.addEventListener("input", () => { cfg.text = area.value; });
      body.append(
        field("widget.text", area),
        el("div", { class: "field-grid" }, [
          field("widget.align", mkSelect([{ value: "left", label: t("chart.alignLeft") }, { value: "center", label: t("chart.alignCenter") }, { value: "right", label: t("chart.alignRight") }], cfg.align || "left", "align", "widget-align")),
          field("widget.size", mkInput(cfg.size ?? 16, "size", "number", "widget-size"))
        ])
      );
    } else if (widget.type === "table") {
      body.appendChild(field("widget.table", mkSelect(tables, cfg.tableId || model.tables[0]?.id || "", "tableId", "widget-table")));
    } else if (widget.type === "filter") {
      const table = tableById(model, cfg.tableId) || model.tables[0];
      if (!cfg.tableId && table) cfg.tableId = table.id;
      body.append(
        field("widget.table", mkSelect(tables, cfg.tableId, "tableId", "widget-table", true)),
        field("widget.column", mkSelect(columnsOf(cfg.tableId), cfg.colId || table?.columns[0]?.id || "", "colId", "widget-col")),
        field("widget.label", mkInput(cfg.label || "", "label", "text", "widget-label"))
      );
    }
  };
  render();
  const result = await openModal({
    title: t("widget.title"),
    size: "medium",
    content: body,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("common.save"), kind: "primary", testId: "widget-save",
        onClick: () => {
          if (widget.type === "filter" && cfg.colId) cfg.columnId = cfg.colId;
          store.updateWidget(widget.id, "history.property", (target) => { target.config = { ...target.config, ...cfg }; });
          return { action: "saved" };
        }
      }
    ]
  });
  return Boolean(result && result.action === "saved");
}





