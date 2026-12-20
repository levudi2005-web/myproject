// Chart Studio dialogs: import wizard, paste, cleaning, transformations,
// statistics, widget configuration, projects, export, templates and help.

import { el, clear, openModal, promptDialog, confirmDialog, notify } from "../../_shared/js/ui.js";
import { readFileText, readFileBytes } from "../../_shared/js/export-utils.js";
import { formatDate } from "../../_shared/js/util.js";
import { t, messageFrom, getLanguage } from "./i18n.js";
import { createColumn, COLUMN_TYPES, AGGREGATIONS, FILTER_OPS, tableById, chartById, columnIndex } from "./model.js";
import { matrixFromCsvText, parseXlsxBuffer, parseJsonText, parsePastedText, detectMatrixTypes, buildTableFromMatrix } from "./data/import.js";
import {
  cleanTrim, cleanRemoveEmptyRows, cleanRemoveEmptyColumns, cleanRemoveDuplicates, cleanReplace, cleanNormalizeText,
  cleanFillMissing, cleanSplitColumn, cleanMergeColumns, cleanParseNumbers, cleanParseDates, cleanConvertType
} from "./data/clean.js";
import { groupAggregate, pivotTable, unpivotTable, joinTables, calculateColumn, distinctValues } from "./data/transform.js";
import { mean, median, mode, variance, stddev, quartiles, correlation, covariance, linearRegression, min, max, range, sum, numericValues, formatNumber } from "./data/stats.js";
import { testFormula } from "./data/formula.js";
import { getTemplateList, buildChartTemplate } from "./templates.js";
import { exportTableData, exportChartPng, exportChartSvg, exportChartPdf, exportDashboardPng, exportDashboardPdf, exportProject, parseProjectBytes } from "./export.js";
import { buildChartOption } from "./chart/options.js";
import { chartTexts } from "./dashboard.js";

function columnSelect(columns, value, onChange, testid = "") {
  const select = el("select", { class: "select-input", dataset: testid ? { testid } : {} });
  for (const column of columns) select.appendChild(el("option", { value: column.id, text: column.name, selected: column.id === value }));
  select.addEventListener("change", () => onChange(select.value));
  return select;
}

function previewTable(matrix, maxRows = 6) {
  const wrap = el("div", { class: "import-preview" });
  if (!matrix || !matrix.length) return wrap;
  const width = Math.min(12, Math.max(...matrix.map((row) => row.length)));
  const tableEl = el("table", { class: "dash-table" });
  matrix.slice(0, maxRows).forEach((row, rowIndex) => {
    const tr = el("tr", { class: rowIndex === 0 ? "is-head" : "" });
    for (let c = 0; c < width; c += 1) {
      const value = row[c];
      tr.appendChild(el(rowIndex === 0 ? "th" : "td", { text: value === null || value === undefined ? "" : String(value) }));
    }
    tableEl.appendChild(tr);
  });
  wrap.appendChild(tableEl);
  if (matrix.length > maxRows) wrap.appendChild(el("p", { class: "field-help", text: t("import.moreRows", { count: matrix.length - maxRows }) }));
  return wrap;
}

export async function openImportDialog({ store }) {
  const state = { file: null, kind: null, sheets: [], sheetIndex: 0, delimiter: "", matrix: [], headerRow: 0, types: [] };
  const fileInput = el("input", { type: "file", class: "sr-only", accept: ".csv,.tsv,.txt,.json,.xlsx,.xls", dataset: { testid: "import-file" } });
  const fileLabel = el("span", { class: "file-name", text: t("dialog.import.noFile") });
  const chooseBtn = el("button", { type: "button", class: "button button-ghost button-small", text: t("dialog.import.choose"), on: { click: () => fileInput.click() } });
  const previewHost = el("div");
  const typesHost = el("div", { class: "import-types" });
  const infoHost = el("p", { class: "field-help", dataset: { testid: "import-info" } });
  const sheetSelect = el("select", { class: "select-input", dataset: { testid: "import-sheet" } });
  const delimiterSelect = el("select", { class: "select-input", dataset: { testid: "import-delimiter" } });
  for (const [value, label] of [["", t("import.delimiterAuto")], [",", "Comma ,"], [";", "Semicolon ;"], ["\t", "Tab"], ["|", "Pipe |"]]) {
    delimiterSelect.appendChild(el("option", { value, text: label, selected: value === "" }));
  }
  const headerSelect = el("select", { class: "select-input", dataset: { testid: "import-header-row" } });
  const sheetRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("import.sheet") }), sheetSelect]);
  const delimiterRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("import.delimiter") }), delimiterSelect]);

  const recomputeSummary = () => {
    const result = buildTableFromMatrix(state.matrix, { headerRow: state.headerRow, types: state.types, name: "preview" });
    infoHost.textContent = t("import.summary", { rows: result.stats.rows, columns: result.stats.columns, issues: result.stats.issues });
  };
  const recompute = () => {
    state.matrix = state.kind === "xlsx" ? state.sheets[state.sheetIndex]?.matrix || [] : state.matrixText || [];
    clear(headerSelect);
    const maxHeader = Math.min(8, state.matrix.length);
    for (let i = 0; i < maxHeader; i += 1) {
      headerSelect.appendChild(el("option", { value: String(i), text: t("import.headerRowN", { n: i + 1 }), selected: i === state.headerRow }));
    }
    state.types = detectMatrixTypes(state.matrix, state.headerRow);
    clear(typesHost);
    for (let c = 0; c < Math.min(state.types.length, 24); c += 1) {
      const select = el("select", { class: "select-input select-small", dataset: { testid: "import-type-select" } });
      for (const type of COLUMN_TYPES) select.appendChild(el("option", { value: type, text: t(`dtype.${type}`), selected: type === state.types[c] }));
      select.addEventListener("change", () => {
        state.types[c] = select.value;
        recomputeSummary();
      });
      typesHost.appendChild(select);
    }
    clear(previewHost);
    previewHost.appendChild(previewTable(state.matrix.slice(state.headerRow), 6));
    recomputeSummary();
  };

  headerSelect.addEventListener("change", () => { state.headerRow = Number(headerSelect.value) || 0; recompute(); });
  sheetSelect.addEventListener("change", () => { state.sheetIndex = Number(sheetSelect.value) || 0; state.headerRow = 0; recompute(); });
  delimiterSelect.addEventListener("change", async () => {
    state.delimiter = delimiterSelect.value;
    if (state.kind === "csv" && state.rawText !== undefined) {
      state.matrixText = (await matrixFromCsvText(state.rawText, { delimiter: state.delimiter })).matrix;
      recompute();
    }
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    fileLabel.textContent = file ? file.name : t("dialog.import.noFile");
    if (!file) return;
    try {
      if (file.size > 15 * 1024 * 1024) throw Object.assign(new Error("too_large"), { code: "too_large" });
      state.file = file;
      const name = file.name.toLowerCase();
      state.headerRow = 0;
      state.sheetIndex = 0;
      if (name.endsWith(".json")) {
        state.kind = "json";
        state.matrixText = parseJsonText(await readFileText(file)).matrix;
      } else if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
        state.kind = "xlsx";
        state.sheets = (await parseXlsxBuffer(await readFileBytes(file))).sheets;
        clear(sheetSelect);
        state.sheets.forEach((sheet, index) => sheetSelect.appendChild(el("option", { value: String(index), text: sheet.name, selected: index === 0 })));
      } else {
        state.kind = "csv";
        state.rawText = await readFileText(file);
        state.matrixText = (await matrixFromCsvText(state.rawText, { delimiter: state.delimiter })).matrix;
      }
      sheetRow.hidden = state.kind !== "xlsx";
      delimiterRow.hidden = state.kind !== "csv";
      recompute();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  });

  const content = el("div", { class: "import-dialog" }, [
    el("p", { class: "field-help", text: t("import.hint") }),
    el("div", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.import.file") }), el("div", { class: "inline-row" }, [chooseBtn, fileLabel])]),
    fileInput,
    sheetRow,
    delimiterRow,
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("import.headerRow") }), headerSelect]),
    el("div", { class: "field" }, [el("span", { class: "field-label", text: t("import.types") }), typesHost]),
    previewHost,
    infoHost
  ]);
  const result = await openModal({
    title: t("dialog.import.title"),
    size: "large",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("common.import"),
        kind: "primary",
        testId: "import-submit",
        onClick: () => {
          if (!state.matrix.length) {
            notify(t("dialog.import.noFile"), { kind: "warning" });
            return false;
          }
          const baseName = (state.file?.name || "Imported").replace(/\.[^.]+$/, "").slice(0, 80);
          const built = buildTableFromMatrix(state.matrix, { headerRow: state.headerRow, types: state.types, name: baseName });
          store.addTable(built.table);
          notify(t("msg.imported"), { kind: "success", timeout: 2400 });
          return { action: "imported", issues: built.stats.issues };
        }
      }
    ]
  });
  return Boolean(result && result.action === "imported");
}

export async function openPasteDialog({ store }) {
  const textarea = el("textarea", { class: "text-input text-area text-mono", rows: 8, placeholder: t("paste.placeholder"), dataset: { testid: "paste-text" } });
  const headerBox = el("input", { type: "checkbox" });
  headerBox.checked = true;
  const delimiterSelect = el("select", { class: "select-input", dataset: { testid: "paste-delimiter" } });
  for (const [value, label] of [["", t("import.delimiterAuto")], ["\t", "Tab"], [",", "Comma ,"], [";", "Semicolon ;"]]) {
    delimiterSelect.appendChild(el("option", { value, text: label, selected: value === "" }));
  }
  const previewHost = el("div");
  const content = el("div", { class: "import-dialog" }, [
    el("p", { class: "field-help", text: t("paste.hint") }),
    textarea,
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("import.delimiter") }), delimiterSelect]),
    el("label", { class: "checkbox-field" }, [headerBox, el("span", { text: t("paste.firstRowHeader") })]),
    previewHost
  ]);
  const result = await openModal({
    title: t("paste.title"),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("common.import"),
        kind: "primary",
        testId: "paste-submit",
        onClick: async () => {
          if (!textarea.value.trim()) {
            notify(t("paste.empty"), { kind: "warning" });
            return false;
          }
          const parsed = await parsePastedText(textarea.value, { delimiter: delimiterSelect.value });
          const built = buildTableFromMatrix(parsed.matrix, { headerRow: 0, name: t("paste.tableName") });
          store.addTable(built.table);
          notify(t("msg.imported"), { kind: "success", timeout: 2400 });
          return { action: "imported" };
        }
      }
    ]
  });
  return Boolean(result && result.action === "imported");
}

export async function openProjectsDialog({ projects, store, onFit = () => {} }) {
  const listHost = el("div", { class: "project-list", dataset: { testid: "project-list" } });
  const searchInput = el("input", { type: "search", class: "text-input", placeholder: t("dialog.projects.search"), dataset: { testid: "projects-search" }, on: { input: () => render() } });
  const countLabel = el("span", { class: "count-chip" });
  let items = [];
  const displayName = (pj) => pj.name || t("chart.untitled");
  const guard = async (fn) => { try { await fn(); } catch (error) { notify(messageFrom(error), { kind: "error" }); } };
  const reload = async () => { items = await projects.listProjects(); render(); };
  const rowBtn = (label, onClick, o = {}) =>
    el("button", { type: "button", class: `button button-small ${o.primary ? "button-primary" : "button-ghost"} ${o.danger ? "is-danger" : ""}`.trim(), text: label, disabled: Boolean(o.disabled), dataset: o.testid ? { testid: o.testid } : {}, on: { click: onClick } });
  const finish = (value) => { const modal = listHost.closest(".modal"); if (modal && modal.__finish) modal.__finish(value); };
  const openProject = (pj) => guard(async () => {
    await projects.openProject(pj.id);
    onFit();
    notify(t("msg.projectOpened"), { kind: "success", timeout: 2200 });
    finish({ action: "opened" });
  });
  const renameProject = async (pj) => {
    const newName = await promptDialog({ title: t("dialog.projects.renameTitle"), label: t("dialog.projects.nameLabel"), value: displayName(pj) });
    if (!newName) return;
    await guard(async () => {
      if (projects.current?.id === pj.id) {
        store.commit("history.rename", (model) => { model.meta.name = newName; });
        await projects.renameProject(newName);
      } else {
        const record = await projects.storage.getProject(pj.id);
        if (!record) return;
        record.name = newName;
        record.updatedAt = Date.now();
        if (record.data?.meta) record.data.meta = { ...record.data.meta, name: newName };
        await projects.storage.saveProject(record);
      }
      notify(t("msg.renamed"), { kind: "success", timeout: 2000 });
      await reload();
    });
  };
  const duplicateProject = async (pj) => {
    const copyName = await promptDialog({ title: t("common.duplicate"), label: t("dialog.projects.nameLabel"), value: `${displayName(pj)} (copy)` });
    if (!copyName) return;
    await guard(async () => {
      const copy = await projects.duplicateProject(pj.id, copyName);
      if (copy?.data) {
        copy.data.meta = { ...(copy.data.meta || {}), name: copyName };
        await projects.storage.saveProject(copy);
      }
      notify(t("msg.duplicated"), { kind: "success", timeout: 2000 });
      await reload();
    });
  };
  const deleteProject = async (pj) => {
    const ok = await confirmDialog({ title: t("dialog.projects.deleteConfirm"), message: t("dialog.projects.deleteConfirmBody", { name: displayName(pj) }), confirmLabel: t("common.delete"), danger: true });
    if (!ok) return;
    await guard(async () => {
      await projects.deleteProject(pj.id);
      notify(t("msg.projectDeleted"), { kind: "success", timeout: 2000 });
      onFit();
      await reload();
    });
  };
  const rowFor = (pj) => {
    const current = projects.current?.id === pj.id;
    return el("div", { class: `list-item project-row${current ? " is-current" : ""}`, dataset: { projectId: pj.id } }, [
      el("div", { class: "project-info" }, [
        el("strong", { class: "project-name", text: displayName(pj) }),
        el("span", { class: "project-meta", text: t("dialog.projects.updated", { time: formatDate(pj.updatedAt, getLanguage()) }) })
      ]),
      el("div", { class: "project-actions" }, [
        rowBtn(current ? t("dialog.projects.current") : t("dialog.projects.open"), () => openProject(pj), { primary: true, disabled: current, testid: "project-open" }),
        rowBtn(t("dialog.projects.rename"), () => renameProject(pj), { testid: "project-rename" }),
        rowBtn(t("dialog.projects.duplicate"), () => duplicateProject(pj), { testid: "project-duplicate" }),
        rowBtn(t("dialog.projects.delete"), () => deleteProject(pj), { danger: true, testid: "project-delete" })
      ])
    ]);
  };
  const render = () => {
    clear(listHost);
    const query = searchInput.value.trim().toLowerCase();
    const visible = items.filter((pj) => !query || displayName(pj).toLowerCase().includes(query));
    countLabel.textContent = t("dialog.projects.count", { count: items.length });
    if (!visible.length) listHost.appendChild(el("p", { class: "empty-hint", text: t("dialog.projects.empty") }));
    for (const pj of visible) listHost.appendChild(rowFor(pj));
  };
  await reload();
  const content = el("div", { class: "projects-dialog" }, [el("p", { class: "field-help", text: t("dialog.projects.hint") }), el("div", { class: "field-row" }, [searchInput, countLabel]), listHost]);
  const result = await openModal({
    title: t("dialog.projects.title"),
    size: "large",
    content,
    actions: [
      {
        label: t("dialog.projects.new"),
        kind: "primary",
        testId: "project-new",
        onClick: async () => {
          try {
            const record = await projects.createProject({ name: t("chart.untitled"), data: projects.createData(), activate: true, save: true });
            onFit();
            notify(t("msg.projectCreated"), { kind: "success", timeout: 2200 });
            return { action: "created", id: record.id };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      },
      { label: t("common.close"), value: null }
    ]
  });
  return result || { action: "closed" };
}

export async function openExportDialog({ store, getChart, getThemeKey, getChartSize }) {
  const options = [
    ["chartPng", "export.chartPng"], ["chartSvg", "export.chartSvg"], ["chartPdf", "export.chartPdf"],
    ["dataCsv", "export.dataCsv"], ["dataXlsx", "export.dataXlsx"], ["dataJson", "export.dataJson"],
    ["dashboardPng", "export.dashboardPng"], ["dashboardPdf", "export.dashboardPdf"],
    ["projectJson", "export.projectJson"], ["projectJsonGz", "export.projectJsonGz"]
  ];
  const targetSelect = el("select", { class: "select-input", dataset: { testid: "export-target" } });
  for (const [value, key] of options) targetSelect.appendChild(el("option", { value, text: t(key) }));
  const scaleSelect = el("select", { class: "select-input", dataset: { testid: "export-scale" } });
  for (const [value, label] of [["1", "1×"], ["2", "2×"], ["3", "3×"]]) scaleSelect.appendChild(el("option", { value, text: label, selected: value === "2" }));
  const content = el("div", { class: "export-dialog" }, [
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.format") }), targetSelect]),
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("export.pixelRatio") }), scaleSelect]),
    el("p", { class: "field-help", text: t("dialog.export.note") })
  ]);
  const result = await openModal({
    title: t("dialog.export.title"),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("dialog.export.doExport"),
        kind: "primary",
        testId: "export-submit",
        onClick: async () => {
          try {
            const target = targetSelect.value;
            const model = store.model;
            const theme = getThemeKey ? getThemeKey() : "light";
            const text = chartTexts();
            const spec = store.chart();
            const size = getChartSize ? getChartSize() : { width: 900, height: 560 };
            if (target === "chartPng") {
              const chart = getChart?.();
              if (!chart) throw Object.assign(new Error("chart_unavailable"), { code: "chart_unavailable" });
              await exportChartPng(chart, { name: spec?.title || "chart", pixelRatio: Number(scaleSelect.value) || 2 });
            } else if (target === "chartSvg" || target === "chartPdf") {
              if (!spec) throw Object.assign(new Error("chart_unavailable"), { code: "chart_unavailable" });
              const option = buildChartOption(tableById(model, spec.tableId), spec, { theme, extraFilters: [], text });
              const payload = { name: spec.title || "chart", width: Math.max(320, size.width), height: Math.max(240, size.height) };
              if (target === "chartSvg") await exportChartSvg(option, payload);
              else await exportChartPdf(option, payload);
            } else if (target === "dataCsv" || target === "dataXlsx" || target === "dataJson") {
              const format = target === "dataCsv" ? "csv" : target === "dataXlsx" ? "xlsx" : "json";
              await exportTableData(store.table(), format, { name: store.table()?.name });
            } else if (target === "dashboardPng" || target === "dashboardPdf") {
              const dashboard = store.dashboard();
              if (!dashboard) throw Object.assign(new Error("nothing_to_export"), { code: "nothing_to_export" });
              if (target === "dashboardPng") await exportDashboardPng(model, dashboard, { name: dashboard.name, theme, text });
              else await exportDashboardPdf(model, dashboard, { name: dashboard.name, theme, text });
            } else if (target === "projectJson" || target === "projectJsonGz") {
              await exportProject(model, target === "projectJson" ? "json" : "jsonGz");
            }
            notify(t("msg.exported"), { kind: "success", timeout: 2400 });
            return { action: "exported" };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      }
    ]
  });
  return Boolean(result && result.action === "exported");
}

export async function openTemplatesDialog({ store }) {
  const grid = el("div", { class: "template-grid", dataset: { testid: "template-grid" } });
  const finish = (value) => {
    const modal = grid.closest(".modal");
    if (modal && modal.__finish) modal.__finish(value);
  };
  for (const info of getTemplateList()) {
    grid.appendChild(
      el("button", {
        type: "button", class: "template-card", title: t(info.nameKey), dataset: { templateId: info.id, testid: "template-card" },
        on: { click: () => finish({ templateId: info.id, nameKey: info.nameKey }) }
      }, [el("span", { class: "template-name", text: t(info.nameKey) })])
    );
  }
  const content = el("div", { class: "template-dialog" }, [el("p", { class: "field-help", text: t("dialog.templates.hint") }), grid]);
  const result = await openModal({ title: t("dialog.templates.title"), size: "large", content, actions: [{ label: t("common.close"), value: null }] });
  if (!result || !result.templateId) return false;
  const template = buildChartTemplate(result.templateId);
  if (!template) return false;
  store.commit("history.template", (model) => {
    Object.assign(model, JSON.parse(JSON.stringify(template)));
    model.meta = { name: t(result.nameKey) };
  }, { source: "template" });
  notify(t("msg.templateApplied"), { kind: "success", timeout: 2400 });
  return true;
}

export async function openHelpDialog() {
  const rows = [
    ["shortcut.save", ["Ctrl+S"]],
    ["shortcut.undo", ["Ctrl+Z", "Ctrl+Y"]],
    ["shortcut.tableEdit", ["Double click", "Enter"]],
    ["shortcut.tableCopy", ["Ctrl+C", "Ctrl+V"]],
    ["shortcut.help", ["F1"]],
    ["shortcut.escape", ["Esc"]]
  ];
  const list = el("ul", { class: "help-list" }, rows.map(([key, keys]) => el("li", {}, [el("span", { text: t(key) }), el("span", { class: "help-keys" }, keys.map((k) => el("kbd", { text: k })))])));
  const content = el("div", { class: "help-dialog" }, [el("section", {}, [el("h3", { text: t("dialog.help.shortcuts") }), list]), el("p", { text: t("help.scope") })]);
  await openModal({ title: t("dialog.help.title"), size: "medium", content, actions: [{ label: t("dialog.help.close"), kind: "primary", value: true }] });
  return true;
}




