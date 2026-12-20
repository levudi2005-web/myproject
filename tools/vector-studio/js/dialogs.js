// Dialogs for Vector Studio: import, export, templates, artboards, projects and help.

import { el, clear, openModal, promptDialog, confirmDialog, notify, iconSvg } from "../../_shared/js/ui.js";
import { readFileBytes, readFileText } from "../../_shared/js/export-utils.js";
import { formatDate } from "../../_shared/js/util.js";
import { sanitizeSvg } from "../../_shared/js/sanitize.js";
import { t, messageFrom, getLanguage } from "./i18n.js";
import { getTemplate, getTemplateList, instantiateTemplate } from "./templates.js";
import { getFabric, enlivenObjects, importSvgString, disposeStaticCanvas } from "./engine/fabric-adapter.js";
import { exportVector, parseProjectBytes } from "./export.js";
import { ARTBOARD_PRESETS } from "./model.js";

export async function openImportDialog({ store, controller }) {
  const fileInput = el("input", {
    type: "file",
    class: "sr-only",
    accept: ".svg,.json,.json.gz,.gz,image/svg+xml,application/json",
    dataset: { testid: "import-file" }
  });
  const fileLabel = el("span", { class: "file-name", text: t("dialog.import.noFile"), dataset: { testid: "import-file-name" } });
  const chooseButton = el(
    "button",
    { type: "button", class: "button button-ghost button-small", dataset: { testid: "import-choose" }, on: { click: () => fileInput.click() } },
    [iconSvg("importFile", 15), el("span", { text: t("dialog.import.choose") })]
  );
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    fileLabel.textContent = file ? file.name : t("dialog.import.noFile");
  });
  const content = el("div", { class: "import-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.import.hintVector") }),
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
          const name = String(file.name || "").toLowerCase();
          try {
            if (name.endsWith(".svg") || String(file.type || "").includes("svg")) {
              if (file.size > 5 * 1024 * 1024) throw Object.assign(new Error("svg_too_large"), { code: "svg_too_large" });
              const text = await readFileText(file);
              const sanitized = sanitizeSvg(text);
              const objects = await importSvgString(sanitized, store.currentArtboard());
              for (const obj of objects) controller.canvas.add(obj);
              controller.canvas.requestRenderAll();
              controller.commit("history.import");
              controller.applySelectionByIds(objects.map((obj) => obj.id));
              const grouped = objects.length === 1 && objects[0].type === "group";
              notify(t(grouped ? "msg.importedSvgGroup" : "msg.importedSvg"), { kind: "success", timeout: 3600 });
              return { action: "imported" };
            }
            if (file.size > 4 * 1024 * 1024) throw Object.assign(new Error("too_large"), { code: "too_large" });
            const bytes = await readFileBytes(file);
            const scene = await parseProjectBytes(bytes);
            store.commitAndRestore("history.import", (model) => {
              Object.assign(model, scene);
            });
            notify(t("msg.imported"), { kind: "success", timeout: 2400 });
            return { action: "imported" };
          } catch (error) {
            notify(messageFrom(error), { kind: "error" });
            return false;
          }
        }
      }
    ]
  });
  return Boolean(result && result.action === "imported");
}

export async function openExportDialog({ store }) {
  const artboards = store.model.artboards || [];
  const formatSelect = el(
    "select",
    { class: "select-input", dataset: { testid: "export-format" } },
    [
      { value: "svg", key: "dialog.export.formatSvg" },
      { value: "png", key: "dialog.export.formatPng" },
      { value: "jpeg", key: "dialog.export.formatJpeg" },
      { value: "pdf", key: "dialog.export.formatPdf" },
      { value: "json", key: "dialog.export.formatJson" },
      { value: "jsonGz", key: "dialog.export.formatJsonGz" }
    ].map((option) => el("option", { value: option.value, text: t(option.key), selected: option.value === "svg" }))
  );
  const artboardSelect = el(
    "select",
    { class: "select-input", dataset: { testid: "export-artboard" } },
    artboards.map((artboard) => el("option", { value: artboard.id, text: artboard.name, selected: artboard.id === store.model.activeArtboardId }))
  );
  const allCheckbox = el("input", { type: "checkbox", dataset: { testid: "export-all-artboards" } });
  const scaleSelect = el(
    "select",
    { class: "select-input", dataset: { testid: "export-scale" } },
    [
      { value: "1", label: "1×" },
      { value: "2", label: "2×" },
      { value: "3", label: "3×" }
    ].map((option) => el("option", { value: option.value, text: option.label, selected: option.value === "2" }))
  );
  const qualityInput = el("input", { type: "number", class: "text-input", min: 0.1, max: 1, step: 0.05, value: "0.92" });
  const bgInput = el("input", { type: "color", class: "color-input", value: "#ffffff" });
  const transparentCheckbox = el("input", { type: "checkbox", dataset: { testid: "export-transparent" } });
  const artboardRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.artboard") }), artboardSelect]);
  const allRow = el("label", { class: "checkbox-field" }, [allCheckbox, el("span", { text: t("dialog.export.allArtboards") })]);
  const bgRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.background") }), bgInput]);
  const transparentRow = el("label", { class: "checkbox-field" }, [transparentCheckbox, el("span", { text: t("dialog.export.transparent") })]);
  const scaleRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.scale") }), scaleSelect]);
  const qualityRow = el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.quality") }), qualityInput]);
  const refreshRows = () => {
    const format = formatSelect.value;
    const raster = format === "png" || format === "jpeg";
    const usesArtboard = format === "svg" || raster || format === "pdf";
    artboardRow.hidden = !usesArtboard || format === "pdf";
    allRow.hidden = format !== "pdf";
    transparentRow.hidden = !raster;
    bgRow.hidden = format === "json" || format === "jsonGz" || format === "pdf" || (raster && transparentCheckbox.checked);
    scaleRow.hidden = !raster;
    qualityRow.hidden = format !== "jpeg";
  };
  formatSelect.addEventListener("change", refreshRows);
  transparentCheckbox.addEventListener("change", refreshRows);
  refreshRows();
  const content = el("div", { class: "export-dialog" }, [
    el("label", { class: "field" }, [el("span", { class: "field-label", text: t("dialog.export.format") }), formatSelect]),
    artboardRow,
    allRow,
    bgRow,
    transparentRow,
    scaleRow,
    qualityRow,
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
            const filename = await exportVector(store.model, formatSelect.value, {
              name: store.model.meta?.name || "",
              artboardId: artboardSelect.value,
              allArtboards: allCheckbox.checked,
              scale: Number(scaleSelect.value) || 1,
              quality: Number(qualityInput.value) || 0.92,
              transparent: transparentCheckbox.checked,
              background: bgInput.value || "#ffffff"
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

export async function openTemplatesDialog({ store, controller }) {
  const grid = el("div", { class: "template-grid", dataset: { testid: "template-grid" } });
  const disposables = [];
  const cards = getTemplateList().map((info) => {
    const thumb = el("div", { class: "template-thumb", "aria-hidden": "true" });
    const name = el("span", { class: "template-name", text: t(info.nameKey) });
    const card = el(
      "button",
      {
        type: "button",
        class: "template-card",
        dataset: { templateId: info.id, testid: "template-card" },
        on: { click: () => finishModal(grid, { templateId: info.id }) }
      },
      [thumb, name]
    );
    card.setAttribute("aria-label", t(info.nameKey));
    grid.appendChild(card);
    return { info, thumb };
  });
  const content = el("div", { class: "template-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.templates.hint") }),
    grid
  ]);
  const modalPromise = openModal({ title: t("dialog.templates.title"), size: "large", content });
  const renderThumbs = async () => {
    const fabric = getFabric();
    for (const { info, thumb } of cards) {
      const template = getTemplate(info.id);
      if (!template) continue;
      const canvasEl = document.createElement("canvas");
      const sc = new fabric.StaticCanvas(canvasEl, { width: 132, height: 82, renderOnAddRemove: false, enableRetinaScaling: false });
      try {
        if (template.artboard.background && template.artboard.background !== "transparent") {
          sc.add(new fabric.Rect({ left: 0, top: 0, width: template.artboard.w, height: template.artboard.h, fill: template.artboard.background, strokeWidth: 0 }));
        }
        const objects = await enlivenObjects(instantiateTemplate(template, { x: 0, y: 0 }));
        for (const obj of objects) sc.add(obj);
        const zoom = Math.min(132 / template.artboard.w, 82 / template.artboard.h);
        sc.setViewportTransform([zoom, 0, 0, zoom, (132 - template.artboard.w * zoom) / 2, (82 - template.artboard.h * zoom) / 2]);
        sc.renderAll();
        thumb.appendChild(canvasEl);
        disposables.push(sc);
      } catch {
        sc.dispose();
      }
    }
  };
  const thumbsPromise = renderThumbs();
  const result = await modalPromise;
  await thumbsPromise;
  for (const canvas of disposables) disposeStaticCanvas(canvas);
  if (!result || !result.templateId) return false;
  const template = getTemplate(result.templateId);
  const artboard = store.currentArtboard();
  if (!template || !artboard) return false;
  const objects = instantiateTemplate(template, artboard);
  store.commitAndRestore("history.template", (model) => {
    const target = model.artboards.find((item) => item.id === model.activeArtboardId);
    if (target) {
      target.w = template.artboard.w;
      target.h = template.artboard.h;
      target.background = template.artboard.background;
    }
    model.objects = objects;
  });
  notify(t("msg.templateApplied"), { kind: "success", timeout: 2400 });
  return true;
}

function smallField(labelKey, control) {
  return el("label", { class: "field" }, [el("span", { class: "field-label", text: t(labelKey) }), control]);
}

export async function openArtboardsDialog({ store, controller }) {
  const listHost = el("div", { class: "artboard-list", dataset: { testid: "artboard-list" } });
  const render = () => {
    clear(listHost);
    const artboards = store.model.artboards || [];
    for (const artboard of artboards) {
      const active = artboard.id === store.model.activeArtboardId;
      const row = el("div", { class: `artboard-row${active ? " is-active" : ""}`, dataset: { artboardId: artboard.id } });
      const smallBtn = (label, onClick, options = {}) =>
        el("button", {
          type: "button",
          class: `button button-small button-ghost${options.danger ? " is-danger" : ""}`,
          text: label,
          title: options.title || label,
          disabled: Boolean(options.disabled),
          dataset: options.testid ? { testid: options.testid } : {},
          on: { click: onClick }
        });
      const head = el("div", { class: "artboard-row-head" }, [
        el("strong", { text: artboard.name }),
        ...(active ? [el("span", { class: "count-chip", text: t("dialog.artboards.active") })] : []),
        smallBtn(t("dialog.artboards.setActive"), () => {
          store.setActiveArtboard(artboard.id);
          controller.fitToArtboard(store.currentArtboard());
          render();
        }, { disabled: active, testid: "artboard-set-active" }),
        smallBtn("↑", () => { store.reorderArtboard(artboard.id, "up"); render(); }, { title: t("layers.moveUp") }),
        smallBtn("↓", () => { store.reorderArtboard(artboard.id, "down"); render(); }, { title: t("layers.moveDown") }),
        smallBtn(t("dialog.artboards.duplicate"), () => {
          const copy = store.duplicateArtboard(artboard.id);
          if (copy) controller.fitToArtboard(store.currentArtboard());
          render();
        }, { testid: "artboard-duplicate" }),
        smallBtn(t("dialog.artboards.delete"), async () => {
          const ok = await confirmDialog({
            title: t("dialog.artboards.deleteConfirm"),
            message: t("dialog.artboards.deleteBody", { name: artboard.name }),
            confirmLabel: t("common.delete"),
            danger: true
          });
          if (!ok) return;
          store.deleteArtboard(artboard.id);
          controller.fitToArtboard(store.currentArtboard());
          render();
        }, { danger: true, disabled: artboards.length <= 1, testid: "artboard-delete" })
      ]);
      const nameInput = el("input", { type: "text", class: "text-input", value: artboard.name, maxlength: 80 });
      nameInput.addEventListener("change", () => { store.updateArtboard(artboard.id, { name: nameInput.value }, { mergeKey: "artboard-name" }); render(); });
      const wInput = el("input", { type: "number", class: "text-input", min: 16, max: 20000, value: String(artboard.w) });
      wInput.addEventListener("change", () => store.updateArtboard(artboard.id, { w: Number(wInput.value) }, { mergeKey: "artboard-size" }));
      const hInput = el("input", { type: "number", class: "text-input", min: 16, max: 20000, value: String(artboard.h) });
      hInput.addEventListener("change", () => store.updateArtboard(artboard.id, { h: Number(hInput.value) }, { mergeKey: "artboard-size" }));
      const bgInput = el("input", { type: "color", class: "color-input", value: artboard.background === "transparent" ? "#ffffff" : artboard.background });
      bgInput.addEventListener("input", () => store.updateArtboard(artboard.id, { background: bgInput.value }, { mergeKey: "artboard-bg" }));
      row.append(head, el("div", { class: "artboard-row-grid" }, [
        smallField("dialog.artboards.name", nameInput),
        smallField("dialog.artboards.width", wInput),
        smallField("dialog.artboards.height", hInput),
        smallField("dialog.artboards.background", bgInput)
      ]));
      listHost.appendChild(row);
    }
  };
  const addName = el("input", { type: "text", class: "text-input", maxlength: 80, dataset: { testid: "artboard-new-name" } });
  const presetSelect = el("select", { class: "select-input", dataset: { testid: "artboard-new-preset" } });
  for (const preset of ARTBOARD_PRESETS) {
    presetSelect.appendChild(el("option", { value: preset.id, text: t(`preset.${preset.id}`), selected: preset.id === "square" }));
  }
  const addBg = el("input", { type: "color", class: "color-input", value: "#ffffff" });
  const addButton = el("button", {
    type: "button",
    class: "button button-primary",
    text: t("dialog.artboards.add"),
    dataset: { testid: "artboard-add" },
    on: {
      click: () => {
        const presetId = presetSelect.value;
        const preset = ARTBOARD_PRESETS.find((item) => item.id === presetId);
        const created = store.addArtboard({
          name: addName.value.trim(),
          w: preset?.w || 1000,
          h: preset?.h || 700,
          presetId,
          background: addBg.value || "#ffffff"
        });
        controller.fitToArtboard(created || store.currentArtboard());
        notify(t("msg.artboardAdded"), { kind: "success" });
        addName.value = "";
        render();
      }
    }
  });
  render();
  const content = el("div", { class: "artboards-dialog" }, [
    el("p", { class: "field-help", text: t("dialog.artboards.hint") }),
    el("div", { class: "artboard-add-form" }, [
      smallField("dialog.artboards.name", addName),
      smallField("dialog.artboards.preset", presetSelect),
      smallField("dialog.artboards.background", addBg)
    ]),
    el("div", { class: "inline-row" }, [addButton]),
    listHost
  ]);
  await openModal({ title: t("dialog.artboards.title"), size: "large", content, actions: [{ label: t("common.close"), kind: "primary", value: true }] });
  return true;
}

export async function openProjectsDialog({ projects, store, onFit = () => {} }) {
  const listHost = el("div", { class: "project-list", dataset: { testid: "project-list" } });
  const searchInput = el("input", {
    type: "search", class: "text-input", placeholder: t("dialog.projects.search"),
    dataset: { testid: "projects-search" }, on: { input: () => render() }
  });
  const countLabel = el("span", { class: "count-chip", dataset: { testid: "projects-count" } });
  let items = [];
  const displayName = (project) => project.name || t("vector.untitled");
  const guard = async (fn) => {
    try { await fn(); } catch (error) { notify(messageFrom(error), { kind: "error" }); }
  };
  const reload = async () => { items = await projects.listProjects(); render(); };
  const render = () => {
    clear(listHost);
    const query = searchInput.value.trim().toLowerCase();
    const visible = items.filter((project) => !query || displayName(project).toLowerCase().includes(query));
    countLabel.textContent = t("dialog.projects.count", { count: items.length });
    if (!visible.length) {
      listHost.appendChild(el("p", { class: "empty-hint", text: t("dialog.projects.empty") }));
      return;
    }
    for (const project of visible) listHost.appendChild(rowFor(project));
  };
  const openProject = (project) => guard(async () => {
    await projects.openProject(project.id);
    onFit();
    notify(t("msg.projectOpened"), { kind: "success", timeout: 2200 });
    finishModal(listHost, { action: "opened" });
  });
  const renameProject = async (project) => {
    const newName = await promptDialog({ title: t("dialog.projects.renameTitle"), label: t("dialog.projects.nameLabel"), value: displayName(project) });
    if (!newName) return;
    await guard(async () => {
      if (projects.current?.id === project.id) {
        store.updateMeta({ name: newName });
        await projects.renameProject(newName);
      } else {
        const record = await projects.storage.getProject(project.id);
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
  const duplicateProject = async (project) => {
    const copyName = await promptDialog({ title: t("common.duplicate"), label: t("dialog.projects.nameLabel"), value: `${displayName(project)} (copy)` });
    if (!copyName) return;
    await guard(async () => {
      const copy = await projects.duplicateProject(project.id, copyName);
      if (copy?.data?.meta) {
        copy.data.meta = { ...copy.data.meta, name: copyName };
        await projects.storage.saveProject(copy);
      }
      notify(t("msg.duplicated"), { kind: "success", timeout: 2000 });
      await reload();
    });
  };
  const deleteProject = async (project) => {
    const ok = await confirmDialog({
      title: t("dialog.projects.deleteConfirm"),
      message: t("dialog.projects.deleteConfirmBody", { name: displayName(project) }),
      confirmLabel: t("common.delete"),
      danger: true
    });
    if (!ok) return;
    await guard(async () => {
      await projects.deleteProject(project.id);
      notify(t("msg.projectDeleted"), { kind: "success", timeout: 2000 });
      onFit();
      await reload();
    });
  };
  const rowBtn = (label, onClick, options = {}) =>
    el("button", {
      type: "button",
      class: `button button-small ${options.primary ? "button-primary" : "button-ghost"}${options.danger ? " is-danger" : ""}`,
      text: label,
      disabled: Boolean(options.disabled),
      dataset: options.testid ? { testid: options.testid } : {},
      on: { click: onClick }
    });
  const rowFor = (project) => {
    const isCurrent = projects.current?.id === project.id;
    return el("div", { class: `list-item project-row${isCurrent ? " is-current" : ""}`, dataset: { projectId: project.id } }, [
      el("div", { class: "project-info" }, [
        el("strong", { class: "project-name", text: displayName(project) }),
        el("span", { class: "project-meta", text: t("dialog.projects.updated", { time: formatDate(project.updatedAt, getLanguage()) }) })
      ]),
      el("div", { class: "project-actions" }, [
        rowBtn(isCurrent ? t("dialog.projects.current") : t("dialog.projects.open"), () => openProject(project), { primary: true, disabled: isCurrent, testid: "project-open" }),
        rowBtn(t("dialog.projects.rename"), () => renameProject(project), { testid: "project-rename" }),
        rowBtn(t("dialog.projects.duplicate"), () => duplicateProject(project), { testid: "project-duplicate" }),
        rowBtn(t("dialog.projects.delete"), () => deleteProject(project), { danger: true, testid: "project-delete" })
      ])
    ]);
  };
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
            const record = await projects.createProject({ name: t("vector.untitled"), data: projects.createData(), activate: true, save: true });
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

export async function openHelpDialog() {
  const shortcuts = [
    ["shortcut.undo", ["Ctrl+Z", "Ctrl+Y"]],
    ["shortcut.save", ["Ctrl+S"]],
    ["shortcut.copy", ["Ctrl+C", "Ctrl+V", "Ctrl+D"]],
    ["shortcut.selectAll", ["Ctrl+A"]],
    ["shortcut.delete", ["Delete", "Backspace"]],
    ["shortcut.group", ["Ctrl+G", "Ctrl+Shift+G"]],
    ["shortcut.boolean", ["Ctrl+Shift+U", "Ctrl+Shift+I"]],
    ["shortcut.tools", ["V", "A", "H", "P", "B"]],
    ["shortcut.penFinish", ["Enter", "Double click"]],
    ["shortcut.nudge", ["←", "↑", "→", "↓"]],
    ["shortcut.escape", ["Esc"]],
    ["shortcut.pan", ["Space + drag", "Middle mouse"]],
    ["shortcut.zoom", ["Ctrl + wheel", "+ / -"]],
    ["shortcut.fit", ["0", "1", "2"]]
  ];
  const list = el(
    "ul",
    { class: "help-list" },
    shortcuts.map(([labelKey, keys]) =>
      el("li", {}, [el("span", { text: t(labelKey) }), el("span", { class: "help-keys" }, keys.map((key) => el("kbd", { text: key })))])
    )
  );
  const content = el("div", { class: "help-dialog" }, [
    el("section", {}, [el("h3", { text: t("dialog.help.shortcuts") }), list]),
    el("section", {}, [el("h3", { text: t("panel.tools") }), el("p", { text: t("tools.hint") })])
  ]);
  await openModal({
    title: t("dialog.help.title"),
    size: "medium",
    content,
    actions: [{ label: t("dialog.help.close"), kind: "primary", value: true }]
  });
  return true;
}





