// Right-side panels for Chart Studio: chart builder/style configuration and
// table info/filter controls.

import { el, clear, notify } from "../../_shared/js/ui.js";
import { CHART_TYPES, PALETTES } from "./chart/options.js";
import { tableById, columnIndex, AGGREGATIONS, FILTER_OPS, COLUMN_TYPES, NUMERIC_TYPES } from "./model.js";
import { t, messageFrom } from "./i18n.js";

function field(labelKey, control) {
  return el("label", { class: "field" }, [el("span", { class: "field-label", text: t(labelKey) }), control]);
}

function section(titleKey, children) {
  return el("section", { class: "inspector-section" }, [el("h3", { text: t(titleKey) }), ...children]);
}

function selectBox(options, value, onChange, testid = "") {
  const select = el("select", { class: "select-input", dataset: testid ? { testid } : {} });
  for (const option of options) {
    select.appendChild(el("option", { value: String(option.value), text: option.labelKey ? t(option.labelKey) : String(option.label), selected: String(option.value) === String(value) }));
  }
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function numberBox(value, onChange, options = {}) {
  const input = el("input", {
    type: "number",
    class: "text-input",
    value: value === null || value === undefined ? "" : String(value),
    min: options.min ?? -1e9,
    max: options.max ?? 1e9,
    step: options.step ?? 1,
    placeholder: options.placeholder || ""
  });
  input.addEventListener("change", () => {
    const raw = input.value.trim();
    onChange(raw === "" ? null : Number(raw));
  });
  return input;
}

function checkbox(labelKey, checked, onChange) {
  const box = el("input", { type: "checkbox" });
  box.checked = Boolean(checked);
  box.addEventListener("change", () => onChange(box.checked));
  return el("label", { class: "checkbox-field" }, [box, el("span", { text: t(labelKey) })]);
}

function actionButton(labelKey, onClick, options = {}) {
  return el("button", {
    type: "button",
    class: `button button-small ${options.kind || ""}`.trim(),
    text: t(labelKey),
    disabled: Boolean(options.disabled),
    dataset: options.testid ? { testid: options.testid } : {},
    on: {
      click: () => {
        try {
          onClick();
        } catch (error) {
          notify(messageFrom(error), { kind: "error" });
        }
      }
    }
  });
}

function actionsGrid(buttons) {
  return el("div", { class: "insp-actions-grid" }, buttons);
}

export function createConfigPanel({ container, store, onStructural = () => {} }) {
  function render() {
    clear(container);
    const model = store.model;
    const chart = store.chart();
    if (!chart) {
      container.appendChild(el("p", { class: "inspector-empty", text: t("chart.noChart") }));
      return;
    }
    const table = tableById(model, chart.tableId) || null;
    const columns = table ? table.columns : [];
    const columnOptions = columns.map((column) => ({ value: column.id, label: `${column.name} (${t(`dtype.${column.type}`)})` }));
    const numericOptions = columns.filter((column) => NUMERIC_TYPES.has(column.type)).map((column) => ({ value: column.id, label: column.name }));
    const update = (mutator, options = {}) => {
      store.updateChart(chart.id, options.labelKey || "history.property", mutator, { source: "chart", mergeKey: options.mergeKey || null });
      if (options.structural) render();
    };

    const titleInput = el("input", { type: "text", class: "text-input", value: chart.title, maxlength: 200, dataset: { testid: "chart-title" } });
    titleInput.addEventListener("change", () => update((target) => { target.title = titleInput.value.slice(0, 200); }, { mergeKey: "chart-title" }));
    const subtitleInput = el("input", { type: "text", class: "text-input", value: chart.subtitle, maxlength: 300 });
    subtitleInput.addEventListener("change", () => update((target) => { target.subtitle = subtitleInput.value.slice(0, 300); }, { mergeKey: "chart-subtitle" }));
    const typeSelect = selectBox(
      CHART_TYPES.map((meta) => ({ value: meta.id, label: t(`chart.type.${meta.id}`) })),
      chart.type,
      (value) => {
        update((target) => { target.type = value; }, { structural: true });
        onStructural();
      },
      "chart-type"
    );
    const tableSelect = selectBox(
      [{ value: "", label: t("chart.noTable") }, ...model.tables.map((item) => ({ value: item.id, label: item.name }))],
      chart.tableId || "",
      (value) => {
        update(
          (target) => {
            target.tableId = value || null;
            target.mapping = { x: null, y: [], series: null, size: null };
            target.filters = [];
            const nextTable = tableById({ tables: model.tables }, value);
            if (nextTable) {
              const firstCat = nextTable.columns.find((column) => ["category", "text", "geo", "date"].includes(column.type)) || nextTable.columns[0];
              const firstNum = nextTable.columns.find((column) => NUMERIC_TYPES.has(column.type)) || nextTable.columns[1] || nextTable.columns[0];
              target.mapping.x = firstCat ? firstCat.id : null;
              if (firstNum) target.mapping.y = [{ col: firstNum.id, kind: "bar", axis: "left" }];
            }
          },
          { structural: true }
        );
        onStructural();
      },
      "chart-table"
    );
    const aggSelect = selectBox(
      AGGREGATIONS.map((fn) => ({ value: fn, label: t(`agg.${fn}`) })),
      chart.aggregation,
      (value) => update((target) => { target.aggregation = value; }),
      "chart-aggregation"
    );
    container.appendChild(
      section("chart.section.data", [
        field("chart.title", titleInput),
        field("chart.subtitle", subtitleInput),
        field("chart.type", typeSelect),
        field("chart.sourceTable", tableSelect),
        field("chart.aggregation", aggSelect),
        actionsGrid([
          actionButton("chart.new", () => { store.addChart(); onStructural(); }, { kind: "button-primary", testid: "chart-new" }),
          actionButton("chart.duplicate", () => { store.duplicateChart(chart.id); onStructural(); }),
          actionButton("chart.delete", () => { store.deleteChart(chart.id); onStructural(); }, { kind: "is-danger", disabled: model.charts.length <= 1 })
        ])
      ])
    );
    if (!table) {
      container.appendChild(el("p", { class: "insp-note", text: t("chart.selectTableHint") }));
      return;
    }

    const mapping = chart.mapping;
    const setColumnDrop = (node, apply) => {
      node.addEventListener("dragover", (event) => {
        if (event.dataTransfer && [...event.dataTransfer.types].includes("text/col-id")) {
          event.preventDefault();
          node.classList.add("is-drop-target");
        }
      });
      node.addEventListener("dragleave", () => node.classList.remove("is-drop-target"));
      node.addEventListener("drop", (event) => {
        event.preventDefault();
        node.classList.remove("is-drop-target");
        const colId = event.dataTransfer?.getData("text/col-id");
        if (colId && columnIndex(table, colId) >= 0) update((target) => apply(target, colId), { structural: true });
      });
    };
    const chips = el(
      "div",
      { class: "column-chips", dataset: { testid: "mapping-chips" } },
      columns.map((column) =>
        el("span", {
          class: "column-chip",
          draggable: "true",
          text: column.name,
          title: `${column.name} · ${t(`dtype.${column.type}`)}`,
          dataset: { colId: column.id },
          on: { dragstart: (event) => event.dataTransfer?.setData("text/col-id", column.id) }
        })
      )
    );
    const xSelect = selectBox([{ value: "", label: t("chart.none") }, ...columnOptions], mapping.x || "", (value) => update((target) => { target.mapping.x = value || null; }, { structural: true }), "map-x");
    const seriesSelect = selectBox([{ value: "", label: t("chart.none") }, ...columnOptions], mapping.series || "", (value) => update((target) => { target.mapping.series = value || null; }, { structural: true }), "map-series");
    const sizeSelect = selectBox([{ value: "", label: t("chart.none") }, ...numericOptions], mapping.size || "", (value) => update((target) => { target.mapping.size = value || null; }, { structural: true }), "map-size");
    const xField = field("chart.xField", xSelect);
    setColumnDrop(xField, (target, colId) => { target.mapping.x = colId; });
    const seriesField = field("chart.seriesField", seriesSelect);
    setColumnDrop(seriesField, (target, colId) => { target.mapping.series = colId; });
    const yRows = el("div", { class: "mapping-y-list", dataset: { testid: "mapping-y-list" } });
    mapping.y.forEach((entry, index) => {
      const colSelect = selectBox(columnOptions, entry.col, (value) => update((target) => { target.mapping.y[index].col = value; }, { structural: true }));
      const kindSelect = selectBox(
        [{ value: "bar", label: t("chart.kind.bar") }, { value: "line", label: t("chart.kind.line") }, { value: "area", label: t("chart.kind.area") }, { value: "scatter", label: t("chart.kind.scatter") }],
        entry.kind,
        (value) => update((target) => { target.mapping.y[index].kind = value; })
      );
      const axisSelect = selectBox(
        [{ value: "left", label: t("chart.axisLeft") }, { value: "right", label: t("chart.axisRight") }],
        entry.axis,
        (value) => update((target) => { target.mapping.y[index].axis = value; })
      );
      const remove = el("button", {
        type: "button",
        class: "icon-button small is-danger",
        text: "×",
        title: t("common.delete"),
        dataset: { testid: "mapping-y-remove" },
        on: { click: () => update((target) => { target.mapping.y.splice(index, 1); }, { structural: true }) }
      });
      yRows.appendChild(el("div", { class: "mapping-y-row" }, [colSelect, kindSelect, axisSelect, remove]));
    });
    const yDrop = el("div", { class: "mapping-y-zone", dataset: { testid: "map-y-zone" } }, [yRows]);
    setColumnDrop(yDrop, (target, colId) => { target.mapping.y.push({ col: colId, kind: "bar", axis: "left" }); });
    const addY = actionButton("chart.addY", () => {
      const used = new Set(mapping.y.map((entry) => entry.col));
      const candidate = numericOptions.find((option) => !used.has(option.value)) || numericOptions[0] || columnOptions[0];
      if (!candidate) return;
      update((target) => { target.mapping.y.push({ col: candidate.value, kind: "bar", axis: "left" }); }, { structural: true });
    }, { testid: "mapping-add-y" });
    container.appendChild(
      section("chart.section.mapping", [
        el("p", { class: "insp-hint", text: t("chart.mappingHint") }),
        chips,
        xField,
        field("chart.yField", yDrop),
        el("div", { class: "inline-row" }, [addY]),
        seriesField,
        field("chart.sizeField", sizeSelect)
      ])
    );

    const filterRows = el("div", { class: "filter-list" });
    chart.filters.forEach((filter, index) => {
      const colSelect = selectBox(columnOptions, filter.col, (value) => update((target) => { target.filters[index].col = value; }));
      const opSelect = selectBox(FILTER_OPS.map((op) => ({ value: op, label: t(`filterop.${op}`) })), filter.op, (value) => update((target) => { target.filters[index].op = value; }));
      const valueInput = el("input", { type: "text", class: "text-input", value: filter.value, placeholder: t("chart.filterValue") });
      valueInput.addEventListener("change", () => update((target) => { target.filters[index].value = valueInput.value.slice(0, 200); }, { mergeKey: `filter-${index}` }));
      const remove = el("button", {
        type: "button",
        class: "icon-button small is-danger",
        text: "×",
        title: t("common.delete"),
        on: { click: () => update((target) => { target.filters.splice(index, 1); }, { structural: true }) }
      });
      filterRows.appendChild(el("div", { class: "filter-row" }, [colSelect, opSelect, valueInput, remove]));
    });
    container.appendChild(
      section("chart.section.filters", [
        filterRows,
        el("div", { class: "inline-row" }, [
          actionButton("chart.addFilter", () => {
            if (!columns.length) return;
            update((target) => { target.filters.push({ col: columns[0].id, op: "contains", value: "" }); }, { structural: true });
          }, { testid: "chart-add-filter" })
        ])
      ])
    );

    const options = chart.options;
    const paletteSelect = selectBox(
      [...Object.keys(PALETTES).map((id) => ({ value: id, label: id })), { value: "custom", label: t("chart.customPalette") }],
      options.palette,
      (value) => update((target) => {
        target.options.palette = value;
        if (value === "custom" && (!target.options.customColors || !target.options.customColors.length)) {
          target.options.customColors = ["#2877f5", "#12c99c", "#ffc142", "#ae91f6", "#5b9bff", "#0f766e", "#e11d48", "#64748b"];
        }
      }, { structural: true }),
      "palette-select"
    );
    const customColors = el(
      "div",
      { class: "inline-row" },
      (options.customColors || []).map((hex, index) => {
        const input = el("input", { type: "color", class: "color-input", value: hex });
        input.addEventListener("change", () => update((target) => {
          const list = [...(target.options.customColors || [])];
          while (list.length <= index) list.push("#2877f5");
          list[index] = input.value;
          target.options.customColors = list.slice(0, 8);
        }, { mergeKey: "custom-color" }));
        return input;
      })
    );
    const backgroundInput = el("input", { type: "color", class: "color-input", value: options.background || "#ffffff" });
    backgroundInput.addEventListener("change", () => update((target) => { target.options.background = backgroundInput.value; }, { mergeKey: "background" }));
    const opacityRange = el("input", { type: "range", class: "range-input", min: "0.1", max: "1", step: "0.05", value: String(options.series.opacity ?? 1) });
    opacityRange.addEventListener("input", () => update((target) => { target.options.series.opacity = Number(opacityRange.value); }, { mergeKey: "opacity" }));
    const symbolSelect = selectBox(
      ["circle", "rect", "roundRect", "triangle", "diamond", "pin", "arrow", "none"].map((value) => ({ value, label: value })),
      options.series.symbol,
      (value) => update((target) => { target.options.series.symbol = value; })
    );
    container.appendChild(
      section("chart.section.style", [
        field("chart.palette", paletteSelect),
        ...(options.palette === "custom" ? [field("chart.customColors", customColors)] : []),
        field("chart.titleAlign", selectBox(
          [{ value: "left", label: t("chart.alignLeft") }, { value: "center", label: t("chart.alignCenter") }, { value: "right", label: t("chart.alignRight") }],
          options.titleAlign,
          (value) => update((target) => { target.options.titleAlign = value; })
        )),
        field("chart.legendPosition", selectBox(
          ["bottom", "top", "left", "right"].map((value) => ({ value, label: value })),
          options.legend.position,
          (value) => update((target) => { target.options.legend.position = value; }, { structural: true })
        )),
        checkbox("chart.showLegend", options.legend.show, (value) => update((target) => { target.options.legend.show = value; })),
        checkbox("chart.showTooltip", options.tooltip.show, (value) => update((target) => { target.options.tooltip.show = value; })),
        field("chart.background", el("div", { class: "field-row" }, [backgroundInput])),
        checkbox("chart.transparent", options.transparentBackground, (value) => update((target) => { target.options.transparentBackground = value; })),
        checkbox("chart.border", options.border, (value) => update((target) => { target.options.border = value; })),
        checkbox("chart.smooth", options.series.smooth, (value) => update((target) => { target.options.series.smooth = value; })),
        checkbox("chart.stack", options.series.stack, (value) => update((target) => { target.options.series.stack = value; })),
        checkbox("chart.seriesLabels", options.series.label, (value) => update((target) => { target.options.series.label = value; })),
        field("chart.opacity", opacityRange),
        el("div", { class: "field-grid" }, [
          field("chart.lineWidth", numberBox(options.series.lineWidth, (value) => update((target) => { target.options.series.lineWidth = value || 2; }), { min: 0.5, max: 20, step: 0.5 })),
          field("chart.symbolSize", numberBox(options.series.symbolSize, (value) => update((target) => { target.options.series.symbolSize = value || 6; }), { min: 2, max: 40 }))
        ]),
        field("chart.symbol", symbolSelect)
      ])
    );

    const axisControls = (axisKey) => {
      const axis = options[axisKey] || {};
      const nameInput = el("input", { type: "text", class: "text-input", value: axis.name || "", maxlength: 80 });
      nameInput.addEventListener("change", () => update((target) => { target.options[axisKey].name = nameInput.value.slice(0, 80); }, { mergeKey: `${axisKey}-name` }));
      return [
        field("chart.axisName", nameInput),
        el("div", { class: "field-grid" }, [
          field("chart.axisMin", numberBox(axis.min, (value) => update((target) => { target.options[axisKey].min = value; }), { placeholder: "auto" })),
          field("chart.axisMax", numberBox(axis.max, (value) => update((target) => { target.options[axisKey].max = value; }), { placeholder: "auto" }))
        ]),
        el("div", { class: "field-grid" }, [
          field("chart.axisInterval", numberBox(axis.interval, (value) => update((target) => { target.options[axisKey].interval = value; }), { min: 0, placeholder: "auto" })),
          field("chart.axisRotate", numberBox(axis.rotate, (value) => update((target) => { target.options[axisKey].rotate = value || 0; }), { min: -90, max: 90 }))
        ]),
        checkbox("chart.hideAxis", axis.hide, (value) => update((target) => { target.options[axisKey].hide = value; })),
        checkbox("chart.showGrid", axis.grid, (value) => update((target) => { target.options[axisKey].grid = value; }))
      ];
    };
    container.appendChild(
      section("chart.section.axes", [
        el("h4", { class: "axis-title", text: t("chart.xAxis") }),
        ...axisControls("xAxis"),
        el("h4", { class: "axis-title", text: t("chart.yAxis") }),
        ...axisControls("yAxis")
      ])
    );
  }

  return { render };
}

export function createTablePanel({ container, store, tableApi }) {
  let filterColumn = null;
  let pendingOp = "contains";
  function render() {
    clear(container);
    const table = store.table();
    if (!table) {
      container.appendChild(el("p", { class: "inspector-empty", text: t("chart.placeholder.noData") }));
      return;
    }
    const hidden = tableApi.getHidden();
    const hiddenCount = table.columns.filter((column) => hidden.has(column.id)).length;
    const sort = tableApi.getSort();
    const sortText = sort.length
      ? sort.map((item) => `${table.columns.find((column) => column.id === item.colId)?.name || ""} ${item.dir === "desc" ? "▼" : "▲"}`).join(", ")
      : t("table.noSort");
    const nameInput = el("input", { type: "text", class: "text-input", value: table.name, maxlength: 120, dataset: { testid: "table-name" } });
    nameInput.addEventListener("change", () => store.renameTable(table.id, nameInput.value));
    const rowsHost = el("div", { class: "table-columns-list", dataset: { testid: "table-columns" } });
    table.columns.forEach((column) => {
      const visibleBox = el("input", { type: "checkbox" });
      visibleBox.checked = !hidden.has(column.id);
      visibleBox.addEventListener("change", () => {
        tableApi.setHidden(column.id, !visibleBox.checked);
        render();
      });
      const colName = el("input", { type: "text", class: "text-input table-col-name", value: column.name, maxlength: 100 });
      colName.addEventListener("change", () => store.renameColumn(table.id, column.id, colName.value));
      const typeSelect = selectBox(COLUMN_TYPES.map((type) => ({ value: type, label: t(`dtype.${type}`) })), column.type, (value) => store.setColumnType(table.id, column.id, value));
      const removeBtn = el("button", {
        type: "button",
        class: "icon-button small is-danger",
        text: "×",
        title: t("table.deleteColumn"),
        disabled: table.columns.length <= 1,
        dataset: { testid: "table-col-delete" },
        on: { click: () => { store.deleteColumn(table.id, column.id); render(); } }
      });
      rowsHost.appendChild(el("div", { class: "table-col-row" }, [visibleBox, colName, typeSelect, removeBtn]));
    });
    const activeFilter = tableApi.getColumnFilter();
    const selection = tableApi.getSelection();
    const defaultCol = filterColumn || activeFilter?.colId || selection?.columnId || table.columns[0].id;
    const filterColSelect = selectBox(table.columns.map((column) => ({ value: column.id, label: column.name })), defaultCol, (value) => { filterColumn = value; render(); }, "table-filter-col");
    const filterOpSelect = selectBox(FILTER_OPS.map((op) => ({ value: op, label: t(`filterop.${op}`) })), activeFilter?.op || pendingOp, (value) => { pendingOp = value; }, "table-filter-op");
    const filterValueInput = el("input", { type: "text", class: "text-input", value: activeFilter?.value || "", placeholder: t("chart.filterValue"), dataset: { testid: "table-filter-value" } });
    container.appendChild(
      section("table.section.table", [
        field("table.name", nameInput),
        el("p", { class: "insp-hint", text: t("table.rowsCols", { rows: table.rows.length, cols: table.columns.length }) }),
        el("p", { class: "insp-hint", text: t("table.sortInfo", { sort: sortText }) }),
        el("div", { class: "inline-row" }, [
          actionButton("table.clearSort", () => { tableApi.clearSort(); render(); }, { disabled: !sort.length, testid: "table-clear-sort" }),
          actionButton("table.showAll", () => { tableApi.showAllColumns(); render(); }, { disabled: hiddenCount === 0, testid: "table-show-all" }),
          actionButton("table.freeze", () => { tableApi.cycleFrozen(); render(); }, { testid: "table-freeze" })
        ]),
        el("p", { class: "insp-hint", text: t("table.freezeInfo", { count: tableApi.getFrozen() }) })
      ])
    );
    container.appendChild(section("table.section.columns", [rowsHost]));
    container.appendChild(
      section("table.section.filter", [
        field("table.filterColumn", filterColSelect),
        field("table.filterOp", filterOpSelect),
        field("table.filterValue", filterValueInput),
        el("div", { class: "inline-row" }, [
          actionButton("table.applyFilter", () => {
            tableApi.setColumnFilter({ colId: filterColSelect.value, op: filterOpSelect.value, value: filterValueInput.value });
            render();
          }, { kind: "button-primary", testid: "table-filter-apply" }),
          actionButton("table.clearFilter", () => { tableApi.setColumnFilter(null); render(); }, { testid: "table-filter-clear" })
        ])
      ])
    );
  }
  return { render };
}






