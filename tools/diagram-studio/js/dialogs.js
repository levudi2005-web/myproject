// Higher-level dialogs for Diagram Studio: templates, import, export, projects and help.

import { el, clear, openModal, promptDialog, confirmDialog, notify, iconSvg } from "../../_shared/js/ui.js";
import { readFileBytes } from "../../_shared/js/export-utils.js";
import { formatDate } from "../../_shared/js/util.js";
import { t, messageFrom, getLanguage } from "./i18n.js";
import { getTemplates, buildTemplate } from "./templates.js";
import { pick } from "./templates-core.js";
import { buildScene } from "./scene.js";
import { sceneHasContent } from "./scene-svg.js";
import { sceneToSvgDom } from "./render.js";
import { exportDiagram, parseDiagramBytes, EXPORT_FORMATS } from "./export.js";

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

function finishModal(rootElement, value) {
  const modal = rootElement && rootElement.closest ? rootElement.closest(".modal") : null;
  if (modal && typeof modal.__finish === "function") modal.__finish(value);
}

function templateThumb(template, language) {
  const box = el("div", { class: "template-thumb", "aria-hidden": "true" });
  try {
    const model = buildTemplate(template.id, language);
    const scene = model ? buildScene(model, { interactive: false, background: "transparent", padding: 18 }) : null;
    if (scene && sceneHasContent(scene)) box.appendChild(sceneToSvgDom(scene, document));
    else box.appendChild(iconSvg("diagram", 34));
  } catch {
    box.appendChild(iconSvg("diagram", 34));
  }
  return box;
}

export async function openTemplatesDialog({ store }) {
  const language = getLanguage();
  const templates = getTemplates(language);
  const grid = el("div", { class: "template-grid", dataset: { testid: "template-grid" } });
  for (const template of templates) {
    const name = pick(template.name, language);
    const desc = pick(template.desc, language);
    const card = el(
      "button",
      {
        type: "button",
        class: "template-card",
        title: name,
        dataset: { templateId: template.id, testid: "template-card" },
        on: {
          click: () => {
            if (template.id === "blank") {
              finishModal(grid, { templateId: "blank", blank: true });
            } else {
              finishModal(grid, { templateId: template.id, blank: false });
            }
          }
        }
      },
      [
        templateThumb(template, language),
        el("span", { class: "template-name", text: name }),
        el("span", { class: "template-desc", text: desc })
      ]
    );
    card.setAttribute("aria-label", name);
    grid.appendChild(card);
  }
  const content = el("div", { class: "template-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.templates.hint") }),
    grid
  ]);
  const result = await openModal({ title: t("dialog.templates.title"), size: "large", content });
  if (!result || !result.templateId) return false;
  if (result.blank) {
    store.applyTemplate("blank", language);
  } else {
    store.applyTemplate(result.templateId, language);
  }
  notify(t("msg.templateApplied"), { kind: "success", timeout: 2400 });
  return true;
}
export async function openImportDialog({ store }) {
  const fileInput = el("input", {
    type: "file",
    class: "sr-only",
    accept: ".json,.json.gz,.gz,application/json",
    dataset: { testid: "import-file" }
  });
  const fileLabel = el("span", { class: "file-name", text: t("dialog.import.noFile"), dataset: { testid: "import-file-name" } });
  const chooseButton = el(
    "button",
    {
      type: "button",
      class: "button button-ghost button-small",
      dataset: { testid: "import-choose" },
      on: { click: () => fileInput.click() }
    },
    [iconSvg("importFile", 15), el("span", { text: t("dialog.import.choose") })]
  );
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    fileLabel.textContent = file ? file.name : t("dialog.import.noFile");
  });
  const content = el("div", { class: "import-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.import.hintDiagram") }),
    el("div", { class: "field" }, [
      el("span", { class: "field-label", text: t("dialog.import.file") }),
      el("div", { class: "inline-row" }, [chooseButton, fileLabel])
    ]),
    fileInput
  ]);
  const result = await openModal({
    title: t("dialog.import.title"),
    size: "medium",
    content,
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: t("common.import"),
        kind: "primary",
        testId: "import-submit",
        onClick: async () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) {
            notify(t("dialog.import.noFile"), { kind: "warning", timeout: 2400 });
            return false;
          }
          if (file.size > MAX_IMPORT_BYTES) {
            notify(t("dialog.import.tooLarge", { mb: Math.round(MAX_IMPORT_BYTES / (1024 * 1024)) }), { kind: "error" });
            return false;
          }
          try {
            const bytes = await readFileBytes(file);
            const model = await parseDiagramBytes(bytes);
            store.importModel(model);
            return { action: "imported" };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      }
    ]
  });
  if (result && result.action === "imported") {
    notify(t("msg.imported"), { kind: "success", timeout: 2400 });
    return true;
  }
  return false;
}
export async function openExportDialog({ store }) {
  const formatOptions = [
    { value: "svg", label: t("dialog.export.formatSvg") },
    { value: "png", label: t("dialog.export.formatPng") },
    { value: "pdf", label: t("dialog.export.formatPdf") },
    { value: "json", label: t("dialog.export.formatJson") },
    { value: "jsonGz", label: t("dialog.export.formatJsonGz") }
  ];
  const formatSelect = el(
    "select",
    { class: "select-input", dataset: { testid: "export-format" } },
    formatOptions.map((option) => el("option", { value: option.value, text: option.label, selected: option.value === "svg" }))
  );
  const backgroundInput = el("input", {
    type: "color",
    class: "color-input",
    value: "#ffffff",
    dataset: { testid: "export-background" }
  });
  const transparentCheckbox = el("input", {
    type: "checkbox",
    dataset: { testid: "export-transparent" }
  });
  const scaleSelect = el(
    "select",
    { class: "select-input", dataset: { testid: "export-scale" } },
    [
      { value: "1", label: "1×" },
      { value: "2", label: "2×" },
      { value: "3", label: "3×" }
    ].map((option) => el("option", { value: option.value, text: option.label, selected: option.value === "2" }))
  );
  const backgroundRow = el("label", { class: "field" }, [
    el("span", { class: "field-label", text: t("dialog.export.background") }),
    backgroundInput
  ]);
  const transparentRow = el("label", { class: "checkbox-field" }, [
    transparentCheckbox,
    el("span", { text: t("dialog.export.transparent") })
  ]);
  const scaleRow = el("label", { class: "field" }, [
    el("span", { class: "field-label", text: t("dialog.export.scale") }),
    scaleSelect
  ]);
  const refreshRows = () => {
    const format = formatSelect.value;
    const raster = format === "svg" || format === "png";
    transparentRow.hidden = !raster;
    backgroundRow.hidden = !raster || transparentCheckbox.checked;
    scaleRow.hidden = format !== "png";
  };
  formatSelect.addEventListener("change", refreshRows);
  transparentCheckbox.addEventListener("change", refreshRows);
  refreshRows();

  const content = el("div", { class: "export-dialog" }, [
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.format") }), formatSelect]),
    backgroundRow,
    transparentRow,
    scaleRow,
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
            const filename = await exportDiagram(store.model, formatSelect.value, {
              name: store.model.meta?.name || "",
              background: backgroundInput.value || "#ffffff",
              transparent: transparentCheckbox.checked,
              scale: Number(scaleSelect.value) || 1
            });
            notify(t("msg.exported"), { kind: "success", timeout: 2400 });
            return { action: "exported", filename };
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
export async function openProjectsDialog({ projects, store = null }) {
  const listHost = el("div", { class: "project-list", dataset: { testid: "project-list" } });
  const searchInput = el("input", {
    type: "search",
    class: "text-input",
    placeholder: t("dialog.projects.search"),
    dataset: { testid: "projects-search" },
    on: { input: () => render() }
  });
  const countLabel = el("span", { class: "count-chip", dataset: { testid: "projects-count" } });
  let items = [];

  const displayName = (project) => project.name || t("diagram.untitled");

  async function reload() {
    items = await projects.listProjects();
    render();
  }

  function render() {
    clear(listHost);
    const query = searchInput.value.trim().toLowerCase();
    const visible = items.filter((project) => !query || displayName(project).toLowerCase().includes(query));
    countLabel.textContent = t("dialog.projects.count", { count: items.length });
    if (!visible.length) {
      listHost.appendChild(el("p", { class: "empty-hint", text: t("dialog.projects.empty") }));
      return;
    }
    for (const project of visible) listHost.appendChild(projectRow(project));
  }

  async function openProject(project) {
    try {
      await projects.openProject(project.id);
      notify(t("msg.projectOpened"), { kind: "success", timeout: 2200 });
      finishModal(listHost, { action: "opened" });
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  }

  async function renameProject(project) {
    const newName = await promptDialog({
      title: t("dialog.projects.renameTitle"),
      label: t("dialog.projects.nameLabel"),
      value: displayName(project)
    });
    if (!newName) return;
    try {
      if (projects.current?.id === project.id) {
        if (store) store.updateMeta({ name: newName });
        await projects.renameProject(newName);
      } else {
        const record = await projects.storage.getProject(project.id);
        if (!record) return;
        record.name = newName;
        record.updatedAt = Date.now();
        if (record.data && record.data.meta) record.data.meta = { ...record.data.meta, name: newName };
        await projects.storage.saveProject(record);
      }
      notify(t("msg.renamed"), { kind: "success", timeout: 2000 });
      await reload();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  }

  async function duplicateProject(project) {
    const copyName = await promptDialog({
      title: t("common.duplicate"),
      label: t("dialog.projects.nameLabel"),
      value: `${displayName(project)} (copy)`
    });
    if (!copyName) return;
    try {
      const copy = await projects.duplicateProject(project.id, copyName);
      if (copy && copy.data && copy.data.meta) {
        copy.data.meta = { ...copy.data.meta, name: copyName };
        await projects.storage.saveProject(copy);
      }
      notify(t("msg.duplicated"), { kind: "success", timeout: 2000 });
      await reload();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  }

  async function deleteProject(project) {
    const ok = await confirmDialog({
      title: t("dialog.projects.deleteConfirm"),
      message: t("dialog.projects.deleteConfirmBody", { name: displayName(project) }),
      confirmLabel: t("common.delete"),
      danger: true
    });
    if (!ok) return;
    try {
      await projects.deleteProject(project.id);
      notify(t("msg.projectDeleted"), { kind: "success", timeout: 2000 });
      await reload();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  }
  function projectRow(project) {
    const isCurrent = projects.current?.id === project.id;
    return el("div", { class: `list-item project-row${isCurrent ? " is-current" : ""}`, dataset: { projectId: project.id } }, [
      el("div", { class: "project-info" }, [
        el("strong", { class: "project-name", text: displayName(project) }),
        el("span", {
          class: "project-meta",
          text: t("dialog.projects.updated", { time: formatDate(project.updatedAt, getLanguage()) })
        })
      ]),
      el("div", { class: "project-actions" }, [
        el("button", {
          type: "button",
          class: "button button-primary button-small",
          text: isCurrent ? t("dialog.projects.current") : t("dialog.projects.open"),
          disabled: isCurrent,
          dataset: { testid: "project-open" },
          on: { click: () => openProject(project) }
        }),
        el("button", {
          type: "button",
          class: "button button-ghost button-small",
          text: t("dialog.projects.rename"),
          dataset: { testid: "project-rename" },
          on: { click: () => renameProject(project) }
        }),
        el("button", {
          type: "button",
          class: "button button-ghost button-small",
          text: t("dialog.projects.duplicate"),
          dataset: { testid: "project-duplicate" },
          on: { click: () => duplicateProject(project) }
        }),
        el("button", {
          type: "button",
          class: "button button-ghost button-small is-danger",
          text: t("dialog.projects.delete"),
          dataset: { testid: "project-delete" },
          on: { click: () => deleteProject(project) }
        })
      ])
    ]);
  }

  await reload();
  const content = el("div", { class: "projects-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.projects.hint") }),
    el("div", { class: "field-row" }, [searchInput, countLabel]),
    listHost
  ]);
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
            const record = await projects.createProject({
              name: t("diagram.untitled"),
              data: projects.createData(),
              activate: true,
              save: true
            });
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

export async function openHelpDialog() {
  const shortcuts = [
    ["shortcut.undo", ["Ctrl+Z", "Ctrl+Y"]],
    ["shortcut.save", ["Ctrl+S"]],
    ["shortcut.copy", ["Ctrl+C", "Ctrl+V", "Ctrl+D"]],
    ["shortcut.selectAll", ["Ctrl+A"]],
    ["shortcut.delete", ["Delete", "Backspace"]],
    ["shortcut.editLabel", ["F2", "Enter"]],
    ["shortcut.nudge", ["←", "↑", "→", "↓"]],
    ["shortcut.escape", ["Esc"]],
    ["shortcut.pan", ["Space + drag", "Middle mouse"]],
    ["shortcut.zoom", ["Ctrl + wheel", "+ / -"]],
    ["shortcut.fit", ["1", "2", "0"]]
  ];
  const list = el(
    "ul",
    { class: "help-list" },
    shortcuts.map(([labelKey, keys]) =>
      el("li", {}, [
        el("span", { text: t(labelKey) }),
        el("span", { class: "help-keys" }, keys.map((key) => el("kbd", { text: key })))
      ])
    )
  );
  const tips = el(
    "ul",
    { class: "help-list" },
    ["canvas.panHint", "canvas.marqueeHint", "canvas.connectHint"].map((key) => el("li", {}, [el("span", { text: t(key) })]))
  );
  const content = el("div", { class: "help-dialog" }, [
    el("section", {}, [el("h3", { text: t("dialog.help.shortcuts") }), list]),
    el("section", {}, [el("h3", { text: t("dialog.help.tips") }), tips])
  ]);
  await openModal({
    title: t("dialog.help.title"),
    size: "medium",
    content,
    actions: [{ label: t("dialog.help.close"), kind: "primary", value: true }]
  });
  return true;
}
