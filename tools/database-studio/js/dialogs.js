// Higher-level dialogs: project manager, import, export and help.

import { DIALECTS, DIALECT_LABELS } from "./model.js";
import { t, messageFor } from "./i18n.js";
import { el, openModal, promptDialog, confirmDialog, notify } from "./ui.js";
import { detectDialect, getCapabilities, parseSql } from "./parser/index.js";
import {
  buildExportSvg,
  buildMarkdown,
  buildMldText,
  buildPdfBlob,
  downloadBlob,
  downloadText,
  parseProjectBlob,
  projectGzipBytes,
  projectJsonText,
  rasterizeSvg,
  sanitizeFilename
} from "./export.js";
import { generateSql } from "./generator/index.js";
import { STARTER_SCHEMAS, findStarterSchema } from "./starter-schemas.js";

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function formatDate(timestamp) {
  try {
    return new Date(timestamp).toLocaleString();
  } catch {
    return "";
  }
}

function finishModal(rootElement, value) {
  const modal = rootElement.closest(".modal");
  if (modal && typeof modal.__finish === "function") modal.__finish(value);
}

export async function importProjectFromRecord(store, record) {
  const name = record.name || t("common.untitled");
  await store.createProject({
    name,
    dialect: record.dialect,
    model: record.model,
    sql: record.sql,
    sqlDirty: false,
    activate: true,
    save: true
  });
  store.emit("projects");
  return true;
}

async function openProjectRow(store, project, list) {
  await store.openProject(project.id);
  notify(t("notify.projectOpened", { name: project.name || t("common.untitled") }), { kind: "success", timeout: 2400 });
  finishModal(list, { action: "opened" });
}

async function renameProjectRow(store, project, isCurrent, list) {
  const newName = await promptDialog({
    title: t("dialog.renameProject.title"),
    label: t("dialog.renameProject.label"),
    value: project.name || ""
  });
  if (!newName) return;
  if (isCurrent) {
    await store.renameProject(newName);
  } else {
    const record = await store.storage.getProject(project.id);
    if (!record) return;
    record.name = newName;
    record.updatedAt = Date.now();
    if (record.model) record.model.meta = { ...record.model.meta, name: newName };
    await store.storage.saveProject(record);
  }
  notify(t("notify.projectRenamed"), { kind: "success", timeout: 2000 });
  finishModal(list, { action: "refresh" });
}

async function duplicateProjectRow(store, project, list) {
  const copyName = await promptDialog({
    title: t("dialog.duplicateProject.title"),
    label: t("dialog.duplicateProject.label"),
    value: `${project.name || t("common.untitled")} copy`
  });
  if (!copyName) return;
  const record = await store.storage.getProject(project.id);
  if (!record) return;
  const now = Date.now();
  record.id = `p_${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  record.name = copyName;
  record.createdAt = now;
  record.updatedAt = now;
  if (record.model) record.model.meta = { ...record.model.meta, name: copyName };
  await store.storage.saveProject(record);
  notify(t("notify.projectDuplicated"), { kind: "success", timeout: 2000 });
  finishModal(list, { action: "refresh" });
}

async function deleteProjectRow(store, project, isCurrent, list) {
  const ok = await confirmDialog({
    title: t("dialog.projects.delete"),
    message: t("dialog.projects.confirmDelete", { name: project.name || t("common.untitled") }),
    confirmLabel: t("common.delete"),
    danger: true
  });
  if (!ok) return;
  await store.storage.deleteProject(project.id);
  if (isCurrent) {
    const remaining = (await store.storage.listProjects()).filter((item) => item.id !== project.id);
    if (remaining.length) await store.openProject(remaining[0].id);
    else await store.createProject({ name: t("common.untitled"), dialect: store.model.dialect, activate: true });
  }
  notify(t("notify.projectDeleted"), { kind: "success", timeout: 2000 });
  finishModal(list, { action: "refresh" });
}

function projectRow(store, project, list) {
  const isCurrent = store.project?.id === project.id;
  return el("div", { class: `project-row${isCurrent ? " is-current" : ""}`, dataset: { projectId: project.id } }, [
    el("div", { class: "project-info" }, [
      el("strong", { class: "project-name", text: project.name || t("common.untitled") }),
      el("span", {
        class: "project-meta",
        text: `${DIALECT_LABELS[project.dialect] || project.dialect} · ${t("dialog.projects.tables", { count: project.tableCount })} · ${formatDate(project.updatedAt)}`
      })
    ]),
    el("div", { class: "project-actions" }, [
      el("button", {
        class: "button button-primary button-small",
        type: "button",
        text: t("dialog.projects.open"),
        disabled: isCurrent,
        dataset: { testid: "project-open" },
        on: { click: () => openProjectRow(store, project, list) }
      }),
      el("button", {
        class: "button button-ghost button-small",
        type: "button",
        text: t("dialog.projects.rename"),
        dataset: { testid: "project-rename" },
        on: { click: () => renameProjectRow(store, project, isCurrent, list) }
      }),
      el("button", {
        class: "button button-ghost button-small",
        type: "button",
        text: t("dialog.projects.duplicate"),
        dataset: { testid: "project-duplicate" },
        on: { click: () => duplicateProjectRow(store, project, list) }
      }),
      el("button", {
        class: "button button-ghost button-small is-danger",
        type: "button",
        text: t("dialog.projects.delete"),
        dataset: { testid: "project-delete" },
        on: { click: () => deleteProjectRow(store, project, isCurrent, list) }
      })
    ])
  ]);
}

export async function openProjectManager(store) {
  if (!store.storage) return { action: "closed" };
  while (true) {
    const projects = await store.storage.listProjects();
    const info = store.storage.info();
    const list = el("div", { class: "project-list" });
    if (!projects.length) list.appendChild(el("p", { class: "empty-hint", text: t("dialog.projects.empty") }));
    for (const project of projects) list.appendChild(projectRow(store, project, list));

    const storageKey =
      info.backend === "dexie"
        ? "dialog.projects.storageDexie"
        : info.backend === "localStorage"
          ? "dialog.projects.storageLocal"
          : "dialog.projects.storageMemory";
    const content = el("div", { class: "project-manager" }, [
      el("p", { class: "storage-note", text: `${t("dialog.projects.storage")}: ${t(storageKey)}` }),
      list
    ]);

    const result = await openModal({
      title: t("dialog.projects.title"),
      size: "large",
      content,
      actions: [
        { label: t("common.close"), value: { action: "closed" } },
        { label: t("dialog.projects.deleteAll"), value: { action: "delete-all" }, kind: "danger" },
        { label: t("dialog.projects.importProject"), value: { action: "import" } },
        { label: t("dialog.projects.new"), value: { action: "new" }, kind: "primary", testId: "project-new" }
      ]
    });
    const action = result?.action || "closed";
    if (action === "refresh") continue;
    if (action === "closed" || action === "opened") return { action };
    if (action === "new") {
      const name = await promptDialog({
        title: t("dialog.newProject.title"),
        label: t("dialog.newProject.label"),
        placeholder: t("dialog.newProject.placeholder"),
        confirmLabel: t("common.create")
      });
      if (!name) continue;
      await store.createProject({ name, dialect: store.model.dialect, activate: true });
      notify(t("notify.projectCreated", { name }), { kind: "success", timeout: 2400 });
      return { action: "created" };
    }
    if (action === "import") return { action: "import" };
    if (action === "delete-all") {
      const ok = await confirmDialog({
        title: t("dialog.projects.deleteAll"),
        message: t("dialog.projects.deleteAllConfirm"),
        confirmLabel: t("common.delete"),
        danger: true
      });
      if (!ok) continue;
      await store.storage.deleteAllProjects();
      await store.createProject({ name: t("common.untitled"), dialect: store.model.dialect, activate: true });
      notify(t("notify.projectsCleared"), { kind: "success", timeout: 2200 });
      return { action: "cleared" };
    }
  }
}

export async function askDialectChoice(title, body, suggested) {
  const select = el("select", { class: "select-input", dataset: { testid: "dialect-choice" } });
  for (const dialect of DIALECTS) {
    const option = el("option", {
      value: dialect,
      text: `${DIALECT_LABELS[dialect]}${dialect === suggested ? " ★" : ""}`
    });
    if (dialect === suggested) option.selected = true;
    select.appendChild(option);
  }
  const result = await openModal({
    title,
    size: "small",
    content: el("div", { class: "form-stack" }, [
      el("p", { class: "dialog-message", text: body }),
      el("label", { class: "field" }, [
        el("span", { class: "field-label", text: t("dialog.import.chooseDialect") }),
        select
      ])
    ]),
    actions: [
      { label: t("common.cancel"), value: null },
      { label: t("common.confirm"), kind: "primary", testId: "dialect-confirm", onClick: () => select.value }
    ]
  });
  return result || null;
}

function readFileBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("file_read_failed"));
    reader.readAsArrayBuffer(file);
  });
}

export async function openImportDialog(store, { initialTab = "sql" } = {}) {
  let activeTab = ["sql", "file", "project"].includes(initialTab) ? initialTab : "sql";
  let sqlFile = null;
  let projectFile = null;

  const dialectSelect = el("select", { class: "select-input", dataset: { testid: "import-dialect" } });
  const autoOption = el("option", { value: "auto", text: t("dialog.import.autoDetect") });
  autoOption.selected = true;
  dialectSelect.appendChild(autoOption);
  for (const dialect of DIALECTS) {
    dialectSelect.appendChild(el("option", { value: dialect, text: DIALECT_LABELS[dialect] }));
  }
  const dialectField = el("label", { class: "field" }, [
    el("span", { class: "field-label", text: t("dialog.import.dialect") }),
    dialectSelect
  ]);

  const sqlArea = el("textarea", {
    class: "text-input sql-import-area",
    rows: 12,
    placeholder: t("dialog.import.sqlPlaceholder"),
    dataset: { testid: "import-sql-text" }
  });
  sqlArea.value = store.sql || "";

  const sqlFileInput = el("input", { type: "file", accept: ".sql", class: "file-input", dataset: { testid: "import-sql-file" } });
  const sqlFileName = el("span", { class: "file-name", text: t("dialog.import.noFile") });
  sqlFileInput.addEventListener("change", () => {
    sqlFile = sqlFileInput.files && sqlFileInput.files[0] ? sqlFileInput.files[0] : null;
    sqlFileName.textContent = sqlFile ? sqlFile.name : t("dialog.import.noFile");
  });

  const projectInput = el("input", {
    type: "file",
    accept: ".json,.gz,.json.gz,application/json,application/gzip",
    class: "file-input",
    dataset: { testid: "import-project-file" }
  });
  const projectFileName = el("span", { class: "file-name", text: t("dialog.import.noFile") });
  projectInput.addEventListener("change", () => {
    projectFile = projectInput.files && projectInput.files[0] ? projectInput.files[0] : null;
    projectFileName.textContent = projectFile ? projectFile.name : t("dialog.import.noFile");
  });

  const asNewCheck = el("input", { type: "checkbox", dataset: { testid: "import-as-new" } });
  asNewCheck.checked = store.model.tables.length > 0;
  const asNewRow = el("label", { class: "checkbox-row" }, [asNewCheck, el("span", { text: t("dialog.import.importAsNew") })]);

  const panels = {
    sql: el("div", { class: "tab-panel", dataset: { panel: "sql" } }, [
      el("label", { class: "field" }, [
        el("span", { class: "field-label", text: t("dialog.import.sqlLabel") }),
        sqlArea
      ])
    ]),
    file: el("div", { class: "tab-panel", dataset: { panel: "file" }, hidden: true }, [
      el("div", { class: "form-stack" }, [
        el("label", { class: "field" }, [
          el("span", { class: "field-label", text: t("dialog.import.chooseFile") }),
          sqlFileInput
        ]),
        sqlFileName
      ])
    ]),
    project: el("div", { class: "tab-panel", dataset: { panel: "project" }, hidden: true }, [
      el("div", { class: "form-stack" }, [
        el("p", { class: "field-hint", text: t("dialog.import.projectHint") }),
        el("label", { class: "field" }, [
          el("span", { class: "field-label", text: t("dialog.import.projectChoose") }),
          projectInput
        ]),
        projectFileName
      ])
    ])
  };

  const tabButtons = {};
  const tabRow = el(
    "div",
    { class: "tabs", role: "tablist" },
    ["sql", "file", "project"].map((tab) => {
      const button = el("button", {
        class: `tab${tab === activeTab ? " is-active" : ""}`,
        type: "button",
        role: "tab",
        text: t(`dialog.import.${tab}Tab`),
        dataset: { tab, testid: `import-tab-${tab}` }
      });
      tabButtons[tab] = button;
      button.addEventListener("click", () => setTab(tab));
      return button;
    })
  );

  const content = el("div", { class: "import-dialog" }, [
    tabRow,
    dialectField,
    panels.sql,
    panels.file,
    panels.project,
    asNewRow
  ]);

  function setTab(tab) {
    activeTab = tab;
    for (const [name, button] of Object.entries(tabButtons)) button.classList.toggle("is-active", name === tab);
    for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== tab;
    const projectMode = tab === "project";
    dialectField.hidden = projectMode;
    asNewRow.hidden = projectMode;
    const submit = content.closest(".modal")?.querySelector('[data-testid="import-submit"]');
    if (submit) submit.textContent = projectMode ? t("dialog.import.importAsNew") : t("common.import");
  }

  async function handleSqlImport(text) {
    const rawDialect = dialectSelect.value;
    let dialect = rawDialect;
    if (!text.trim()) {
      notify(t("notify.emptySql"), { kind: "warning" });
      return false;
    }
    if (rawDialect === "auto") {
      const detection = detectDialect(text);
      if (detection.dialect && detection.confident) {
        dialect = detection.dialect;
      } else {
        const title = t(detection.dialect ? "dialog.import.detectUncertainTitle" : "dialog.import.detectFailedTitle");
        const body = t(detection.dialect ? "dialog.import.detectUncertainBody" : "dialog.import.detectFailedBody");
        const chosen = await askDialectChoice(title, body, detection.dialect || "postgres");
        if (!chosen) return false;
        dialect = chosen;
      }
    }
    if (asNewCheck.checked) {
      const parsed = await parseSql(text, { dialect, existingModel: null });
      const baseName = sqlFile?.name?.replace(/\.sql$/i, "") || t("common.untitled");
      await store.createProject({
        name: baseName,
        dialect,
        model: parsed.model,
        sql: text,
        sqlDirty: false,
        activate: true
      });
      store.diagnostics = parsed.diagnostics || [];
      store.parseStats = parsed.stats || null;
      store.refreshIssues();
      store.emit("parsed", { diagnostics: store.diagnostics, stats: store.parseStats });
      store.emit("issues");
      store.emit("status");
      const failed = parsed.stats?.failed || 0;
      notify(t("notify.sqlApplied", { parsed: parsed.stats?.parsed || 0, failed }), {
        kind: failed ? "warning" : "success",
        timeout: 3200
      });
      if (failed) notify(t("notify.sqlApplyErrors", { count: failed }), { kind: "warning" });
      return true;
    }
    if (dialect !== store.model.dialect) store.setDialect(dialect);
    const result = await store.applySqlText({ sqlText: text });
    if (!result.ok) return false;
    const failed = result.stats?.failed || 0;
    notify(t("notify.sqlApplied", { parsed: result.stats?.parsed || 0, failed }), {
      kind: failed ? "warning" : "success",
      timeout: 3200
    });
    if (failed) notify(t("notify.sqlApplyErrors", { count: failed }), { kind: "warning" });
    return true;
  }

  async function handleProjectImport() {
    if (!projectFile) {
      notify(t("dialog.import.noFile"), { kind: "warning" });
      return false;
    }
    if (projectFile.size > MAX_FILE_BYTES) {
      notify(t("dialog.import.fileTooLarge"), { kind: "error" });
      return false;
    }
    try {
      const bytes = await readFileBuffer(projectFile);
      const record = await parseProjectBlob(bytes);
      await importProjectFromRecord(store, record);
      notify(t("notify.importDone"), { kind: "success", timeout: 2400 });
      return true;
    } catch {
      notify(t("dialog.import.invalidProject"), { kind: "error" });
      return false;
    }
  }

  const result = await openModal({
    title: t("dialog.import.title"),
    size: "large",
    content,
    onMount: () => setTab(activeTab),
    actions: [
      { label: t("common.cancel"), value: false },
      {
        label: t("common.import"),
        kind: "primary",
        testId: "import-submit",
        close: false,
        onClick: async (dialog, finish) => {
          let ok = false;
          if (activeTab === "project") {
            ok = await handleProjectImport();
          } else if (activeTab === "file") {
            if (!sqlFile) {
              notify(t("dialog.import.noFile"), { kind: "warning" });
              return;
            }
            if (!/\.sql$/i.test(sqlFile.name)) {
              notify(t("dialog.import.unsupportedFile"), { kind: "error" });
              return;
            }
            if (sqlFile.size > MAX_FILE_BYTES) {
              notify(t("dialog.import.fileTooLarge"), { kind: "error" });
              return;
            }
            try {
              const buffer = await readFileBuffer(sqlFile);
              const text = new TextDecoder("utf-8").decode(new Uint8Array(buffer));
              ok = await handleSqlImport(text);
            } catch (error) {
              notify(t("err.fileRead", { reason: String(error?.message || error) }), { kind: "error" });
              return;
            }
          } else {
            ok = await handleSqlImport(sqlArea.value);
          }
          if (ok) finish(true);
        }
      }
    ]
  });
  return result === true;
}

function exportRow(key, title, hint, run, extra = null) {
  return el("div", { class: "export-option" }, [
    el("div", { class: "export-option-text" }, [el("strong", { text: title }), el("span", { class: "field-hint", text: hint })]),
    el("div", { class: "export-option-actions" }, [
      extra,
      el("button", {
        class: "button button-primary button-small",
        type: "button",
        text: t("common.download"),
        dataset: { testid: `export-${key}` },
        on: { click: () => currentRunner?.(run) }
      })
    ])
  ]);
}

let currentRunner = null;

export async function openExportDialog(store, { getCanvasResult } = {}) {
  const { copyText } = await import("./export.js");
  const baseName = sanitizeFilename(store.model.meta.name || store.project?.name || "usad-studio");
  const targetSelect = el("select", { class: "select-input", dataset: { testid: "export-target" } });
  for (const dialect of DIALECTS) {
    const option = el("option", { value: dialect, text: DIALECT_LABELS[dialect] });
    if (dialect === store.model.dialect) option.selected = true;
    targetSelect.appendChild(option);
  }
  const warningsBox = el("div", { class: "export-warnings", dataset: { testid: "export-warnings" } });

  function refreshWarnings() {
    while (warningsBox.firstChild) warningsBox.removeChild(warningsBox.firstChild);
    let warnings = [];
    try {
      warnings = generateSql(store.model, targetSelect.value, { header: false }).warnings || [];
    } catch (error) {
      warnings = [{ severity: "error", code: "export_failed", reason: String(error?.message || error) }];
    }
    warningsBox.appendChild(el("h4", { class: "inspector-subtitle", text: `${t("dialog.export.warnings")} (${warnings.length})` }));
    if (!warnings.length) {
      warningsBox.appendChild(el("p", { class: "empty-hint small", text: t("dialog.export.noWarnings") }));
      return;
    }
    const list = el("ul", { class: "warning-list" });
    for (const warning of warnings) {
      list.appendChild(
        el("li", {
          class: `warning-item is-${warning.severity || "warning"}`,
          text: messageFor(warning.code, { ...warning, dialect: DIALECT_LABELS[targetSelect.value] }, "warn")
        })
      );
    }
    warningsBox.appendChild(list);
  }
  targetSelect.addEventListener("change", refreshWarnings);
  refreshWarnings();

  const status = el("p", { class: "export-status", dataset: { testid: "export-status" } });

  async function runExport(fn) {
    try {
      const filename = await fn();
      if (filename) {
        status.textContent = t("notify.exportDone", { filename });
        notify(t("notify.exportDone", { filename }), { kind: "success", timeout: 2600 });
      }
      return filename;
    } catch (error) {
      const reason = String(error?.message || error);
      status.textContent = t("notify.exportFailed", { reason });
      notify(t("notify.exportFailed", { reason }), { kind: "error" });
      return null;
    }
  }
  currentRunner = runExport;

  const pngScale = el("select", { class: "select-input select-small", dataset: { testid: "export-png-scale" } });
  for (const value of ["1", "2", "3"]) {
    const option = el("option", { value, text: `${value}×` });
    if (value === "2") option.selected = true;
    pngScale.appendChild(option);
  }

  const optionList = el("div", { class: "export-options" });
  optionList.appendChild(
    exportRow(
      "sql",
      t("dialog.export.sql"),
      t("dialog.export.sqlHint"),
      () => {
        const generated = generateSql(store.model, targetSelect.value);
        const filename = `${baseName}_${targetSelect.value}.sql`;
        downloadText(filename, generated.sql, "application/sql;charset=utf-8");
        return filename;
      },
      el("button", {
        class: "button button-ghost button-small",
        type: "button",
        text: t("dialog.export.copySql"),
        dataset: { testid: "export-copy-sql" },
        on: {
          click: async () => {
            const generated = generateSql(store.model, targetSelect.value);
            const ok = await copyText(generated.sql);
            notify(ok ? t("notify.copied") : t("err.unknown"), { kind: ok ? "success" : "error", timeout: 1800 });
          }
        }
      })
    )
  );
  optionList.appendChild(
    exportRow("json", t("dialog.export.json"), t("dialog.export.jsonHint"), () => {
      const filename = `${baseName}.usad.json`;
      downloadText(filename, projectJsonText(store), "application/json;charset=utf-8");
      return filename;
    })
  );
  optionList.appendChild(
    exportRow("json-gz", t("dialog.export.jsonGz"), t("dialog.export.jsonGzHint"), async () => {
      const filename = `${baseName}.usad.json.gz`;
      const bytes = await projectGzipBytes(store);
      downloadBlob(filename, new Blob([bytes], { type: "application/gzip" }));
      return filename;
    })
  );
  optionList.appendChild(
    exportRow("svg", t("dialog.export.svg"), t("dialog.export.svgHint"), () => {
      const built = buildExportSvg(getCanvasResult?.());
      const filename = `${baseName}.svg`;
      downloadText(filename, built.svgText, "image/svg+xml;charset=utf-8");
      return filename;
    })
  );
  optionList.appendChild(
    exportRow("png", t("dialog.export.png"), t("dialog.export.pngHint"), async () => {
      const built = buildExportSvg(getCanvasResult?.());
      const blob = await rasterizeSvg(built.svgText, built.width, built.height, Number(pngScale.value) || 2);
      const filename = `${baseName}.png`;
      downloadBlob(filename, blob);
      return filename;
    }, pngScale)
  );
  optionList.appendChild(
    exportRow("pdf", t("dialog.export.pdf"), t("dialog.export.pdfHint"), async () => {
      const built = buildExportSvg(getCanvasResult?.());
      const blob = await buildPdfBlob(built.svgText, built.width, built.height);
      const filename = `${baseName}.pdf`;
      downloadBlob(filename, blob);
      return filename;
    })
  );
  optionList.appendChild(
    exportRow("mld", t("dialog.export.mld"), t("dialog.export.mldHint"), () => {
      const filename = `${baseName}_mld.txt`;
      downloadText(filename, buildMldText(store.model));
      return filename;
    })
  );
  optionList.appendChild(
    exportRow("markdown", t("dialog.export.markdown"), t("dialog.export.markdownHint"), () => {
      const filename = `${baseName}.md`;
      downloadText(filename, buildMarkdown(store.model), "text/markdown;charset=utf-8");
      return filename;
    })
  );

  const content = el("div", { class: "export-dialog" }, [
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.target") }), targetSelect]),
    warningsBox,
    optionList,
    status
  ]);
  try {
    await openModal({ title: t("dialog.export.title"), size: "large", content });
  } finally {
    currentRunner = null;
  }
  return true;
}

export async function openStarterDialog(store) {
  const grid = el("div", { class: "starter-grid", dataset: { testid: "starter-grid" } });
  for (const starter of STARTER_SCHEMAS) {
    grid.appendChild(
      el(
        "button",
        {
          type: "button",
          class: "starter-card",
          dataset: { starterId: starter.id, testid: "starter-card" },
          on: { click: () => finishModal(grid, { id: starter.id }) }
        },
        [
          el("strong", { text: t(starter.nameKey) }),
          el("span", { class: "field-hint", text: t(starter.descKey) })
        ]
      )
    );
  }
  const content = el("div", { class: "starter-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.starters.hint") }),
    grid
  ]);
  const result = await openModal({
    title: t("dialog.starters.title"),
    size: "large",
    content,
    actions: [{ label: t("common.close"), value: null }]
  });
  if (!result || !result.id) return false;
  const starter = findStarterSchema(result.id);
  if (!starter) return false;
  const parsed = await parseSql(starter.sql, { dialect: starter.dialect, existingModel: null });
  const name = t(starter.nameKey);
  await store.createProject({
    name,
    dialect: starter.dialect,
    model: parsed.model,
    sql: starter.sql,
    sqlDirty: false,
    activate: true
  });
  store.diagnostics = parsed.diagnostics || [];
  store.parseStats = parsed.stats || null;
  store.refreshIssues();
  store.emit("parsed", { diagnostics: store.diagnostics, stats: store.parseStats });
  store.emit("issues");
  store.emit("status");
  const failed = parsed.stats?.failed || 0;
  notify(t("notify.starterApplied", { name }), {
    kind: failed ? "warning" : "success",
    timeout: 2800
  });
  if (failed) notify(t("notify.sqlApplyErrors", { count: failed }), { kind: "warning" });
  return true;
}

export async function openHelpDialog() {
  const capabilities = getCapabilities();
  const shortcuts = [
    "shortcuts.undo", "shortcuts.redo", "shortcuts.delete", "shortcuts.duplicate", "shortcuts.escape",
    "shortcuts.save", "shortcuts.search", "shortcuts.help", "shortcuts.zoom", "shortcuts.fit",
    "shortcuts.pan", "shortcuts.marquee", "shortcuts.connect", "shortcuts.applySql", "shortcuts.format"
  ];
  const dialectBlocks = DIALECTS.map((dialect) => {
    const cap = capabilities[dialect];
    return el("details", { class: "cap-block" }, [
      el("summary", { text: `${cap.label} — ${cap.library}` }),
      el("h5", { text: t("cap.testedSyntax") }),
      el("ul", {}, cap.testedSyntax.map((item) => el("li", { text: item }))),
      el("h5", { text: t("cap.knownLimits") }),
      el("ul", {}, cap.knownLimits.map((item) => el("li", { text: item })))
    ]);
  });
  const content = el("div", { class: "help-dialog" }, [
    el("section", {}, [
      el("h3", { text: t("dialog.help.privacy") }),
      el("p", { text: t("dialog.help.privacyBody") })
    ]),
    el("section", {}, [
      el("h3", { text: t("shortcuts.title") }),
      el("ul", { class: "shortcut-list" }, shortcuts.map((key) => el("li", { text: t(key) })))
    ]),
    el("section", {}, [
      el("h3", { text: t("dialog.help.syntax") }),
      el("div", { class: "cap-list" }, dialectBlocks)
    ]),
    el("p", {}, [
      el("a", { class: "text-link", href: "licenses.html", target: "_blank", rel: "noopener", text: t("dialog.help.licenses") })
    ])
  ]);
  await openModal({ title: t("dialog.help.title"), size: "large", content });
}
