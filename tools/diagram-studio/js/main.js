// USaD Diagram Studio — application bootstrap and UI wiring.

import { t, initI18n, onLanguageChange } from "./i18n.js";
import { initTheme } from "../../_shared/js/theme.js";
import { ProjectStorage } from "../../_shared/js/storage.js";
import { ProjectService } from "../../_shared/js/projects.js";
import { DiagramStore } from "./store.js";
import { CanvasController } from "./canvas.js";
import { attachCanvasInteractions } from "./canvas-input.js";
import { createInspector } from "./inspector.js";
import { SHAPE_CATEGORIES, shapesByCategory, createNodeDefaults } from "./shapes.js";
import { DIAGRAM_FORMAT, createModel, sanitizeImportedModel } from "./model.js";
import { LAYOUT_DIRECTIONS } from "./layout.js";
import { snapTo } from "./geometry.js";
import { buildScene } from "./scene.js";
import { sceneToSvgDom } from "./render.js";
import {
  openExportDialog,
  openHelpDialog,
  openImportDialog,
  openProjectsDialog,
  openTemplatesDialog
} from "./dialogs.js";
import { clear, el, initUi, injectIcons, notify, setUiTranslator } from "../../_shared/js/ui.js";

const $ = (id) => document.getElementById(id);

let store = null;
let controller = null;
let inspector = null;
let projects = null;
let storage = null;
let saveState = "saved";
let loading = false;
let nameSyncTimer = 0;
let shapeCategory = "all";
let shapeListEl = null;
let minimapVisible = true;
const panelPrefs = { sidebar: null, inspector: null };

function projectName() {
  return store?.model?.meta?.name || projects?.current?.name || t("diagram.untitled");
}

function updateProjectDisplay() {
  if (!store) return;
  const name = projectName();
  const chip = $("project-name");
  if (chip) chip.textContent = name;
  document.title = `${name} — ${t("app.title")}`;
}

function updateStorageDisplay() {
  const info = storage?.info?.();
  if (!info) return;
  const backendKey =
    info.backend === "dexie"
      ? "status.backendIndexedDB"
      : info.backend === "localStorage"
        ? "status.backendLocal"
        : "status.backendMemory";
  const element = $("status-backend");
  if (!element) return;
  element.textContent = t(backendKey);
  element.title = info.backend === "dexie" ? t(backendKey) : t("msg.storageFallback");
  element.classList.toggle("is-warning", info.backend !== "dexie");
}

function setToggle(id, active) {
  const button = $(id);
  if (!button) return;
  button.classList.toggle("is-active", Boolean(active));
  button.setAttribute("aria-pressed", String(Boolean(active)));
}

function updateToolbar() {
  if (!store) return;
  $("btn-undo").disabled = !store.history.canUndo();
  $("btn-redo").disabled = !store.history.canRedo();
  const hasSelection = store.selection.size > 0;
  $("btn-duplicate").disabled = !hasSelection;
  $("btn-delete").disabled = !hasSelection;
  $("btn-fit-selection").disabled = !hasSelection;
  const direction = store.model.settings?.layoutDirection || "TB";
  const directionSelect = $("layout-direction");
  if (directionSelect) directionSelect.value = LAYOUT_DIRECTIONS.includes(direction) ? direction : "TB";
  setToggle("btn-toggle-grid", store.model.settings?.grid !== false);
  setToggle("btn-toggle-minimap", minimapVisible);
  const main = $("studio-main");
  setToggle("btn-toggle-sidebar", !main.classList.contains("hide-sidebar"));
  setToggle("btn-toggle-inspector", !main.classList.contains("hide-inspector"));
}

function updateStatusBar() {
  if (!store) return;
  const projectEl = $("status-project");
  const countsEl = $("status-counts");
  const zoomEl = $("status-zoom");
  const saveEl = $("status-save");
  if (projectEl) projectEl.textContent = t("status.project", { name: projectName() });
  if (countsEl) {
    countsEl.textContent = t("status.counts", {
      nodes: store.model.nodes.length,
      edges: store.model.edges.length
    });
  }
  if (zoomEl) zoomEl.textContent = t("status.zoom", { zoom: Math.round((controller?.view?.scale || 1) * 100) });
  if (saveEl) {
    const saveKey =
      saveState === "saving"
        ? "status.saving"
        : saveState === "dirty"
          ? "status.dirty"
          : saveState === "error"
            ? "status.error"
            : "status.saved";
    saveEl.textContent = t(saveKey);
    saveEl.dataset.state = saveState;
  }
  updateStorageDisplay();
}

function updateEmptyState() {
  const empty = $("canvas-empty");
  if (empty) empty.hidden = Boolean(store.model.nodes.length);
}

function applyPanelVisibility() {
  const main = $("studio-main");
  if (!main) return;
  const width = window.innerWidth;
  const narrow = width <= 900;
  const auto = width <= 1180 ? { sidebar: false, inspector: false } : { sidebar: true, inspector: true };
  const classes = { sidebar: "hide-sidebar", inspector: "hide-inspector" };
  for (const key of Object.keys(classes)) {
    const visible = panelPrefs[key] === null ? auto[key] : panelPrefs[key];
    main.classList.toggle(classes[key], !visible);
    main.classList.toggle(`mobile-show-${key}`, narrow && visible);
  }
  updateToolbar();
}

function applyMinimapVisibility() {
  const minimap = $("minimap");
  if (minimap) minimap.hidden = !minimapVisible;
}
function snapValue(value) {
  const step = Number(store.model.settings?.snap) || 0;
  return step > 0 ? snapTo(value, step) : Math.round(value);
}

function addShapeAtCenter(type) {
  const defaults = createNodeDefaults(type);
  const center = controller.viewCenterWorld();
  const offset = (store.model.nodes.length % 5) * 18;
  const x = snapValue(center.x - defaults.w / 2 + offset);
  const y = snapValue(center.y - defaults.h / 2 + offset);
  const created = store.addNodeAt(type, x, y);
  if (created) controller.emit("created", created);
  return created;
}

function createDefaultModel() {
  const model = createModel();
  model.meta.name = t("diagram.untitled");
  return model;
}

function shapePreview(type) {
  const node = createNodeDefaults(type, { id: "preview", x: 0, y: 0, label: type === "text" ? "Aa" : "" });
  const scene = buildScene(createModel({ nodes: [node], edges: [] }), {
    interactive: false,
    background: "transparent",
    padding: 4
  });
  const svg = sceneToSvgDom(scene, document);
  svg.setAttribute("class", "shape-preview");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.setAttribute("aria-hidden", "true");
  return svg;
}

function renderPalette() {
  const host = $("shape-palette");
  if (!host) return;
  clear(host);
  const options = [
    { value: "all", label: t("common.all") },
    ...SHAPE_CATEGORIES.map((category) => ({ value: category, label: t(`category.${category}`) }))
  ];
  const select = el(
    "select",
    {
      class: "select-input select-small",
      "aria-label": t("sidebar.category"),
      title: t("sidebar.category"),
      dataset: { testid: "shape-category" },
      on: {
        change: (event) => {
          shapeCategory = event.target.value;
          renderShapeList();
        }
      }
    },
    options.map((option) =>
      el("option", { value: option.value, text: option.label, selected: option.value === shapeCategory })
    )
  );
  host.appendChild(el("div", { class: "palette-category" }, [select]));
  shapeListEl = el("div", { class: "shape-list", dataset: { testid: "shape-list" } });
  host.appendChild(shapeListEl);
  renderShapeList();
}

function renderShapeList() {
  if (!shapeListEl) return;
  clear(shapeListEl);
  const categories = shapeCategory === "all" ? SHAPE_CATEGORIES : [shapeCategory];
  for (const category of categories) {
    const types = shapesByCategory(category);
    if (!types.length) continue;
    const grid = el("div", { class: "shape-grid" });
    for (const type of types) {
      const name = t(`shape.${type}`);
      const button = el(
        "button",
        {
          type: "button",
          class: "shape-item",
          title: name,
          draggable: true,
          dataset: { shape: type, testid: `shape-${type}` },
          on: { click: () => addShapeAtCenter(type) }
        },
        [shapePreview(type), el("span", { class: "shape-item-label", text: name })]
      );
      button.setAttribute("aria-label", name);
      button.addEventListener("dragstart", (event) => {
        if (!event.dataTransfer) return;
        event.dataTransfer.setData("application/x-usad-shape", type);
        event.dataTransfer.effectAllowed = "copy";
      });
      grid.appendChild(button);
    }
    shapeListEl.appendChild(
      el("section", { class: "palette-section" }, [el("h3", { text: t(`category.${category}`) }), grid])
    );
  }
}

function createProjectService() {
  storage = new ProjectStorage({ dbName: "usad_diagram", fallbackKey: "usad_diagram" });
  projects = new ProjectService({
    storage,
    studio: "diagram",
    format: DIAGRAM_FORMAT,
    defaultName: t("diagram.untitled"),
    getData: () => store.model,
    setData: (data) => {
      let model;
      try {
        model = sanitizeImportedModel(data);
      } catch {
        model = createModel();
      }
      loading = true;
      try {
        store.loadModel(model);
      } finally {
        loading = false;
      }
    },
    createData: () => createDefaultModel(),
    onStatus: (status, _record, error) => {
      saveState = status;
      if (status === "error" && error) notify(t("msg.saveFailed"), { kind: "error" });
      updateStatusBar();
    }
  });
  return projects;
}

function scheduleNameSync() {
  if (nameSyncTimer) window.clearTimeout(nameSyncTimer);
  nameSyncTimer = window.setTimeout(() => {
    nameSyncTimer = 0;
    if (!projects?.current) return;
    const name = String(store.model.meta?.name || "").trim();
    if (!name || projects.current.name === name) return;
    projects.renameProject(name).catch(() => {});
  }, 700);
}

async function saveProject() {
  try {
    await projects.saveNow({ force: true });
  } catch {
    /* the status handler already surfaced the error */
  }
}

function undoAction() {
  if (store.undo()) {
    const labelKey = store.history.currentLabelKey() || "history.edit";
    notify(t("msg.undo", { label: t(labelKey) }), { kind: "info", timeout: 1600 });
  } else {
    notify(t("msg.nothingToUndo"), { kind: "info", timeout: 1600 });
  }
}

function redoAction() {
  if (store.redo()) {
    const labelKey = store.history.currentLabelKey() || "history.edit";
    notify(t("msg.redo", { label: t(labelKey) }), { kind: "info", timeout: 1600 });
  } else {
    notify(t("msg.nothingToRedo"), { kind: "info", timeout: 1600 });
  }
}

function runAutoLayout() {
  if (!store.model.nodes.length) {
    notify(t("msg.layoutEmpty"), { kind: "info", timeout: 2000 });
    return;
  }
  const direction = $("layout-direction")?.value || store.model.settings?.layoutDirection || "TB";
  store.runAutoLayout(direction);
  notify(t("msg.layoutDone"), { kind: "success", timeout: 1800 });
  window.requestAnimationFrame(() => controller.fit());
}
async function doTemplates() {
  const applied = await openTemplatesDialog({ store });
  if (applied && store.model.nodes.length) {
    window.requestAnimationFrame(() => controller.fit());
  }
}

async function doImport() {
  const imported = await openImportDialog({ store });
  if (imported && store.model.nodes.length) {
    window.requestAnimationFrame(() => controller.fit());
  }
}

async function doProjects() {
  await openProjectsDialog({ projects, store });
  updateProjectDisplay();
  updateEmptyState();
  updateToolbar();
  updateStatusBar();
  if (store.model.nodes.length) window.requestAnimationFrame(() => controller.fit());
}

function populateDirectionSelect() {
  const select = $("layout-direction");
  if (!select) return;
  const currentValue = store?.model?.settings?.layoutDirection || select.value || "TB";
  clear(select);
  for (const direction of LAYOUT_DIRECTIONS) {
    select.appendChild(
      el("option", {
        value: direction,
        text: t(`direction.${direction}`),
        selected: direction === currentValue
      })
    );
  }
  select.value = LAYOUT_DIRECTIONS.includes(currentValue) ? currentValue : "TB";
}

function wireStaticEvents() {
  const click = (id, handler) => $(id)?.addEventListener("click", handler);

  click("btn-templates", doTemplates);
  click("btn-empty-templates", doTemplates);
  click("btn-auto-layout", runAutoLayout);
  click("btn-undo", undoAction);
  click("btn-redo", redoAction);
  click("btn-duplicate", () => store.duplicateSelection());
  click("btn-delete", () => store.deleteSelection());
  click("btn-zoom-out", () => controller.zoomBy(1 / 1.2));
  click("btn-zoom-in", () => controller.zoomBy(1.2));
  click("btn-zoom-reset", () => controller.resetZoom());
  click("btn-fit", () => controller.fit());
  click("btn-fit-selection", () => controller.fitSelection());

  $("layout-direction")?.addEventListener("change", (event) => {
    const value = event.target.value;
    if (!LAYOUT_DIRECTIONS.includes(value)) return;
    store.updateSettings({ layoutDirection: value });
  });

  click("btn-toggle-grid", () => {
    store.updateSettings({ grid: !(store.model.settings?.grid !== false) });
  });

  click("btn-toggle-minimap", () => {
    minimapVisible = !minimapVisible;
    applyMinimapVisibility();
    updateToolbar();
  });

  click("btn-toggle-sidebar", () => {
    const main = $("studio-main");
    panelPrefs.sidebar = main.classList.contains("hide-sidebar");
    applyPanelVisibility();
  });

  click("btn-toggle-inspector", () => {
    const main = $("studio-main");
    panelPrefs.inspector = main.classList.contains("hide-inspector");
    applyPanelVisibility();
  });

  click("btn-projects", doProjects);
  click("btn-import", doImport);
  click("btn-empty-import", doImport);
  click("btn-empty-add", () => addShapeAtCenter("rect"));
  click("btn-export", () => openExportDialog({ store }));
  click("btn-help", () => openHelpDialog());

  window.addEventListener("resize", () => {
    let frame = window.requestAnimationFrame(() => {
      frame = 0;
      applyPanelVisibility();
    });
    return frame;
  });
}

function setupSplitters() {
  const main = $("studio-main");
  if (!main) return;
  const configs = [
    { id: "splitter-sidebar", variable: "--sidebar-width", prop: "sidebar", min: 170, max: 460, sign: 1 },
    { id: "splitter-inspector", variable: "--inspector-width", prop: "inspector", min: 220, max: 540, sign: -1 }
  ];
  for (const config of configs) {
    const splitter = $(config.id);
    if (!splitter) continue;
    splitter.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = parseFloat(getComputedStyle(main).getPropertyValue(config.variable)) || config.min;
      splitter.classList.add("is-dragging");
      splitter.setPointerCapture?.(event.pointerId);
      const move = (moveEvent) => {
        const delta = (moveEvent.clientX - startX) * config.sign;
        const next = Math.max(config.min, Math.min(config.max, startWidth + delta));
        main.style.setProperty(config.variable, `${Math.round(next)}px`);
      };
      const up = () => {
        splitter.classList.remove("is-dragging");
        splitter.removeEventListener("pointermove", move);
        splitter.removeEventListener("pointerup", up);
        splitter.removeEventListener("pointercancel", up);
        window.requestAnimationFrame(() => controller?.emit("resize"));
      };
      splitter.addEventListener("pointermove", move);
      splitter.addEventListener("pointerup", up);
      splitter.addEventListener("pointercancel", up);
    });
  }
}

function setupKeyboard() {
  document.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "s") {
      if (!event.defaultPrevented) {
        event.preventDefault();
        saveProject();
      }
      return;
    }
    if (event.key === "F1") {
      if (document.querySelector("#modal-root .modal-overlay")) return;
      event.preventDefault();
      openHelpDialog();
    }
  });
}

function setupUnloadGuard() {
  window.addEventListener("beforeunload", (event) => {
    if (projects?.dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}
function wireStoreEvents() {
  store.on("model", () => {
    if (!loading) {
      projects?.markDirty();
      scheduleNameSync();
    }
    updateEmptyState();
    updateProjectDisplay();
    updateToolbar();
    updateStatusBar();
  });
  store.on("selection", () => updateToolbar());
  store.on("history", () => updateToolbar());
  controller.on("view", () => updateStatusBar());
}

async function boot() {
  initI18n();
  initTheme();
  initUi({ toastContainer: $("toast-container") });
  setUiTranslator(t);
  injectIcons();

  store = new DiagramStore();
  createProjectService();
  controller = new CanvasController({ svg: $("canvas-svg"), area: $("canvas-area"), store });
  inspector = createInspector({ root: $("inspector-panel"), store, t });
  attachCanvasInteractions(controller, {
    store,
    t,
    onAction: (action) => {
      if (action === "save") saveProject();
      else if (action === "history") updateToolbar();
    }
  });

  window.usadStudio = {
    store,
    get controller() {
      return controller;
    },
    get inspector() {
      return inspector;
    },
    get projects() {
      return projects;
    }
  };

  populateDirectionSelect();
  renderPalette();
  wireStaticEvents();
  wireStoreEvents();
  setupSplitters();
  setupKeyboard();
  setupUnloadGuard();
  applyMinimapVisibility();
  applyPanelVisibility();

  try {
    await projects.init();
  } catch (error) {
    if (typeof console !== "undefined") console.error(error);
    notify(t("dialog.projects.storageWarning"), { kind: "error" });
    store.loadModel(createDefaultModel());
  }

  const info = storage.info();
  if (info && info.backend !== "dexie") {
    notify(t("dialog.projects.storageWarning"), { kind: "warning", timeout: 7000 });
  }

  updateStorageDisplay();
  updateProjectDisplay();
  updateEmptyState();
  updateToolbar();
  updateStatusBar();

  onLanguageChange(() => {
    populateDirectionSelect();
    renderPalette();
    inspector?.render();
    updateProjectDisplay();
    updateToolbar();
    updateStatusBar();
  });

  if (store.model.nodes.length) window.requestAnimationFrame(() => controller.fit());
  document.documentElement.dataset.studioReady = "1";
}

boot().catch((error) => {
  if (typeof console !== "undefined") console.error(error);
  notify(String(error?.message || error), { kind: "error" });
  document.documentElement.dataset.studioReady = "1";
});



