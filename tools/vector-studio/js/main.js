// USaD Vector Studio — application bootstrap, panels, toolbar and shortcuts.

import { t, initI18n, onLanguageChange, messageFrom } from "./i18n.js";
import { initTheme, onThemeChange } from "../../_shared/js/theme.js";
import { ProjectStorage } from "../../_shared/js/storage.js";
import { ProjectService } from "../../_shared/js/projects.js";
import { initUi, setUiTranslator, injectIcons, notify, iconSvg, clear, el, isTypingTarget, promptDialog } from "../../_shared/js/ui.js";
import { createVectorScene, VectorStore } from "./store.js";
import { CanvasController } from "./canvas-controller.js";
import { createCommands } from "./commands.js";
import { createInspector } from "./inspector.js";
import { createLayersPanel } from "./layers.js";
import {
  openArtboardsDialog, openExportDialog, openHelpDialog, openImportDialog, openProjectsDialog, openTemplatesDialog
} from "./dialogs.js";
import { getTemplate, getTemplateList, instantiateTemplate } from "./templates.js";
import { OBJECT_EXTRA_PROPS } from "./model.js";
import {
  builtinAssets, createAssetObjects, deleteUserAsset, loadFavoriteAssets, loadUserAssets,
  saveFavoriteAssets, saveUserAsset
} from "./assets.js";
import { createImageObject, enlivenObjects, importSvgString } from "./engine/fabric-adapter.js";
import { sanitizeSvg } from "../../_shared/js/sanitize.js";
import { readFileDataUrl, readFileText } from "../../_shared/js/export-utils.js";

const $ = (id) => document.getElementById(id);

const TOOL_LIST = [
  "select", "direct", "hand", "pen", "pencil", "rect", "roundRect", "ellipse", "circle", "triangle",
  "polygon", "star", "line", "arrow", "diamond", "hexagon", "speech", "text", "image"
];
const TOOL_GLYPH = {
  select: "↖", direct: "⌖", hand: "✋", pen: "✒", pencil: "✎", rect: "▭", roundRect: "▢",
  ellipse: "◯", circle: "●", triangle: "△", polygon: "⬠", star: "★", line: "╱", arrow: "→",
  diamond: "◆", hexagon: "⬡", speech: "▱", text: "T", image: "▣"
};
const CATEGORY_KEYS = {
  shapes: "assets.catShapes", icons: "assets.catIcons", arrows: "assets.catArrows",
  symbols: "assets.catSymbols", decorations: "assets.catDecorations", ui: "assets.catUi",
  user: "assets.catUser"
};

let store = null;
let controller = null;
let commands = null;
let inspector = null;
let layers = null;
let projects = null;
let storage = null;
let saveState = "saved";
let loading = true;
let rebuildSeq = 0;
let assetCategory = "shapes";
let assetFavoritesOnly = false;
let assetsQuery = "";
let favorites = new Set();
let allAssets = [];
const panelPrefs = { sidebar: null, inspector: null };

function projectName() {
  return store?.model?.meta?.name || projects?.current?.name || t("vector.untitled");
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
  const element = $("status-backend");
  if (!info || !element) return;
  const key = info.backend === "dexie" ? "status.backendIndexedDB" : info.backend === "localStorage" ? "status.backendLocal" : "status.backendMemory";
  element.textContent = t(key);
  element.title = info.backend === "dexie" ? t(key) : t("msg.storageFallback");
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
  const active = controller?.canvas ? controller.canvas.getActiveObjects() : [];
  $("btn-undo").disabled = !store.history.canUndo();
  $("btn-redo").disabled = !store.history.canRedo();
  $("btn-duplicate").disabled = !active.length;
  $("btn-delete").disabled = !active.length;
  $("btn-group").disabled = active.length < 2;
  $("btn-ungroup").disabled = !(active.length === 1 && active[0].type === "group");
  for (const id of ["btn-union", "btn-difference", "btn-intersection", "btn-exclude"]) $(id).disabled = active.length < 2;
  const settings = store.model.settings || {};
  setToggle("btn-toggle-grid", settings.grid !== false);
  setToggle("btn-toggle-rulers", settings.showRulers !== false);
  setToggle("btn-toggle-guides", settings.showGuides !== false);
  const main = $("studio-main");
  setToggle("btn-toggle-sidebar", !main.classList.contains("hide-sidebar"));
  setToggle("btn-toggle-inspector", !main.classList.contains("hide-inspector"));
}

function updateStatusBar() {
  if (!store) return;
  const artboard = store.currentArtboard();
  $("status-project").textContent = t("status.project", { name: projectName() });
  $("status-counts").textContent = t("status.counts", { objects: store.model.objects?.length || 0 });
  $("status-artboard").textContent = t("status.artboard", { name: artboard?.name || "—" });
  $("status-zoom").textContent = t("status.zoom", { zoom: Math.round((controller?.canvas?.getZoom() || 1) * 100) });
  const saveEl = $("status-save");
  const saveKey = saveState === "saving" ? "status.saving" : saveState === "dirty" ? "status.dirty" : saveState === "error" ? "status.error" : "status.saved";
  saveEl.textContent = t(saveKey);
  saveEl.dataset.state = saveState;
  updateStorageDisplay();
}

function updateEmptyState() {
  const empty = $("canvas-empty");
  if (empty) empty.hidden = Boolean(store?.model?.objects?.length);
}

function updateAll() {
  updateProjectDisplay();
  updateToolbar();
  updateStatusBar();
  updateEmptyState();
}

function markDirty() {
  if (!loading) projects?.markDirty();
}

function runCommand(fn) {
  return async () => {
    try {
      await fn();
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  };
}

function updateToolTiles() {
  document.querySelectorAll(".tool-tile").forEach((tile) => {
    tile.classList.toggle("is-active", tile.dataset.tool === controller?.tool);
  });
}

function selectTool(tool) {
  if (tool === "image") {
    $("image-file-input")?.click();
    return;
  }
  controller.setTool(tool);
}

function renderTools() {
  const host = $("pane-tools");
  if (!host) return;
  clear(host);
  const grid = el("div", { class: "tools-grid" });
  for (const tool of TOOL_LIST) {
    grid.appendChild(
      el(
        "button",
        {
          type: "button",
          class: `tool-tile${controller?.tool === tool ? " is-active" : ""}`,
          title: t(`tools.${tool}`),
          dataset: { tool, testid: `tool-${tool}` },
          on: { click: () => selectTool(tool) }
        },
        [el("span", { class: "tool-glyph", text: TOOL_GLYPH[tool] || "•" }), el("span", { text: t(`tools.${tool}`) })]
      )
    );
  }
  host.append(grid, el("p", { class: "pane-hint", text: t("tools.hint") }));
}

function applyTemplateById(id) {
  const template = getTemplate(id);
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

function renderTemplates() {
  const host = $("template-grid");
  if (!host) return;
  clear(host);
  for (const info of getTemplateList()) {
    host.appendChild(
      el(
        "button",
        {
          type: "button",
          class: "template-card",
          title: t(info.nameKey),
          dataset: { templateId: info.id, testid: "template-card" },
          on: { click: () => applyTemplateById(info.id) }
        },
        [
          el("div", { class: "template-thumb", "aria-hidden": "true" }, [iconSvg("layout", 26)]),
          el("span", { class: "template-name", text: t(info.nameKey) })
        ]
      )
    );
  }
}

function refreshAssetsList() {
  allAssets = [...builtinAssets(), ...loadUserAssets()];
  favorites = loadFavoriteAssets();
}

function assetPreview(asset) {
  const box = el("div", { class: "asset-preview", "aria-hidden": "true" });
  if (asset.kind === "path") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${asset.viewBox || 100} ${asset.viewBox || 100}`);
    svg.setAttribute("width", "42");
    svg.setAttribute("height", "42");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", asset.d);
    path.setAttribute("fill", asset.strokeOnly ? "none" : "currentColor");
    path.setAttribute("stroke", asset.strokeOnly ? "currentColor" : "none");
    path.setAttribute("stroke-width", asset.strokeOnly ? "3" : "0");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    box.appendChild(svg);
  } else {
    box.appendChild(iconSvg(asset.kind === "user" ? "group" : "layout", 26));
  }
  return box;
}

function renderAssets() {
  const catsHost = $("asset-categories");
  const grid = $("asset-grid");
  if (!catsHost || !grid) return;
  clear(catsHost);
  for (const cat of Object.keys(CATEGORY_KEYS)) {
    catsHost.appendChild(
      el("button", {
        type: "button",
        class: `asset-cat${assetCategory === cat ? " is-active" : ""}`,
        text: t(CATEGORY_KEYS[cat]),
        dataset: { category: cat, testid: `asset-cat-${cat}` },
        on: { click: () => { assetCategory = cat; renderAssets(); } }
      })
    );
  }
  const favToggle = $("assets-fav-toggle");
  favToggle.classList.toggle("is-active", assetFavoritesOnly);
  favToggle.setAttribute("aria-pressed", String(assetFavoritesOnly));
  clear(grid);
  const query = assetsQuery.trim().toLowerCase();
  const visible = allAssets.filter((asset) => {
    if (asset.category !== assetCategory) return false;
    if (assetFavoritesOnly && !favorites.has(asset.id)) return false;
    if (!query) return true;
    return String(asset.name).toLowerCase().includes(query) || String(asset.keywords || "").toLowerCase().includes(query);
  });
  if (!visible.length) {
    grid.appendChild(el("p", { class: "inspector-empty", text: t("assets.empty") }));
    return;
  }
  for (const asset of visible) {
    const card = el("div", { class: "asset-card", draggable: "true", title: asset.name, dataset: { assetId: asset.id, testid: "asset-card" } }, [
      assetPreview(asset),
      el("span", { class: "asset-name", text: asset.name })
    ]);
    card.appendChild(
      el("button", {
        type: "button",
        class: `asset-fav${favorites.has(asset.id) ? " is-active" : ""}`,
        text: "★",
        title: t("assets.favoritesOnly"),
        dataset: { action: "favorite" },
        on: {
          click: (event) => {
            event.stopPropagation();
            if (favorites.has(asset.id)) favorites.delete(asset.id);
            else favorites.add(asset.id);
            saveFavoriteAssets(favorites);
            renderAssets();
          }
        }
      })
    );
    if (asset.kind === "user") {
      card.appendChild(
        el("button", {
          type: "button",
          class: "asset-del",
          text: "✕",
          title: t("assets.delete"),
          dataset: { action: "delete" },
          on: {
            click: (event) => {
              event.stopPropagation();
              deleteUserAsset(asset.id);
              refreshAssetsList();
              renderAssets();
              notify(t("msg.assetDeleted"), { kind: "success", timeout: 2000 });
            }
          }
        })
      );
    }
    card.addEventListener("click", () => insertAssetAt(asset, controller.viewCenterWorld()));
    card.addEventListener("dragstart", (event) => {
      event.dataTransfer?.setData("text/usad-asset", asset.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
    });
    grid.appendChild(card);
  }
}

async function insertAssetAt(asset, point) {
  try {
    const objects = await createAssetObjects(asset, { x: point.x, y: point.y, size: 140, enlivenObjects });
    if (!objects.length) return;
    for (const obj of objects) controller.canvas.add(obj);
    controller.canvas.requestRenderAll();
    controller.suppressSelectionSync = true;
    try {
      if (objects.length === 1) controller.canvas.setActiveObject(objects[0]);
      else controller.canvas.setActiveObject(new controller.fabric.ActiveSelection(objects, { canvas: controller.canvas }));
    } finally {
      controller.suppressSelectionSync = false;
    }
    controller.commit("history.add");
    controller.syncSelectionFromCanvas();
  } catch (error) {
    notify(messageFrom(error), { kind: "error" });
  }
}

async function saveSelectionAsAsset() {
  const objects = controller.canvas.getActiveObjects().filter(Boolean);
  if (!objects.length) {
    notify(t("assets.noSelection"), { kind: "warning", timeout: 2400 });
    return;
  }
  const name = await promptDialog({ title: t("assets.nameTitle"), label: t("assets.nameLabel"), value: objects[0].name || "Asset" });
  if (!name) return;
  const serialized = objects.map((obj) => JSON.parse(JSON.stringify(obj.toObject(OBJECT_EXTRA_PROPS))));
  const saved = saveUserAsset(name, serialized);
  if (!saved) {
    notify(t("err.too_large"), { kind: "error" });
    return;
  }
  refreshAssetsList();
  assetCategory = "user";
  renderAssets();
  notify(t("msg.assetSaved"), { kind: "success", timeout: 2200 });
}

function setupImageInput() {
  const input = el("input", {
    type: "file",
    id: "image-file-input",
    class: "sr-only",
    accept: "image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
  });
  document.body.appendChild(input);
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > 6 * 1024 * 1024) throw Object.assign(new Error("too_large"), { code: "too_large" });
      const center = controller.viewCenterWorld();
      const artboard = store.currentArtboard();
      if (String(file.type).includes("svg") || file.name.toLowerCase().endsWith(".svg")) {
        const sanitized = sanitizeSvg(await readFileText(file));
        const objects = await importSvgString(sanitized, artboard);
        for (const obj of objects) controller.canvas.add(obj);
        controller.canvas.requestRenderAll();
        controller.applySelectionByIds(objects.map((item) => item.id));
        controller.commit("history.import");
        notify(t("msg.importedSvg"), { kind: "success", timeout: 2600 });
        return;
      }
      const dataUrl = await readFileDataUrl(file);
      const image = await createImageObject(dataUrl, { left: 0, top: 0, maxSize: 640 });
      image.set({
        left: center.x - image.getScaledWidth() / 2,
        top: center.y - image.getScaledHeight() / 2
      });
      image.setCoords();
      controller.canvas.add(image);
      controller.canvas.setActiveObject(image);
      controller.canvas.requestRenderAll();
      controller.commit("history.add");
      notify(t("msg.imported"), { kind: "success", timeout: 2000 });
    } catch (error) {
      notify(messageFrom(error), { kind: "error" });
    }
  });
}

async function rebuildFromModel({ fit = false } = {}) {
  const token = ++rebuildSeq;
  await controller.rebuild(store.model);
  if (token !== rebuildSeq) return;
  controller.renderOverlay();
  if (fit) controller.fitToArtboard();
  inspector.refresh();
  layers.refresh();
  updateAll();
  updateToolTiles();
}

function wireStore() {
  store.on("restore", (payload) => {
    const source = payload?.source || "load";
    rebuildFromModel({ fit: source !== "history" }).finally(() => {
      if (source !== "load") projects.markDirty();
    });
  });
  store.on("model", () => {
    controller.renderOverlay();
    updateStatusBar();
    if (!inspector.updating) inspector.refresh();
    markDirty();
  });
  store.on("objects", (payload) => {
    layers.refresh();
    controller.renderOverlay();
    updateAll();
    if (payload?.source !== "inspector") inspector.refresh();
    markDirty();
  });
  store.on("selection", () => {
    inspector.refresh();
    layers.refresh();
    updateToolbar();
  });
  store.on("artboard", () => {
    controller.renderOverlay();
    updateStatusBar();
    updateToolbar();
  });
  store.on("history", () => updateToolbar());
}

function setupTabs() {
  document.querySelectorAll("[data-left-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.leftTab;
      document.querySelectorAll("[data-left-tab]").forEach((item) => {
        const on = item === button;
        item.classList.toggle("is-active", on);
        item.setAttribute("aria-selected", String(on));
      });
      for (const pane of ["tools", "assets", "templates"]) {
        const element = $(`pane-${pane}`);
        if (element) element.hidden = pane !== tab;
      }
      if (tab === "assets") renderAssets();
      if (tab === "templates") renderTemplates();
    });
  });
  document.querySelectorAll("[data-right-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.rightTab;
      document.querySelectorAll("[data-right-tab]").forEach((item) => {
        const on = item === button;
        item.classList.toggle("is-active", on);
        item.setAttribute("aria-selected", String(on));
      });
      $("pane-inspector").hidden = tab !== "inspector";
      $("pane-layers").hidden = tab !== "layers";
      if (tab === "layers") layers.refresh();
    });
  });
}

function setupSplitters() {
  const main = $("studio-main");
  const bind = (splitterId, cssVar, min, max, invert) => {
    const splitter = $(splitterId);
    if (!splitter) return;
    splitter.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const computed = parseFloat(getComputedStyle(main).getPropertyValue(cssVar)) || (invert ? 272 : 232);
      const onMove = (moveEvent) => {
        const delta = (moveEvent.clientX - startX) * (invert ? -1 : 1);
        const next = Math.max(min, Math.min(max, computed + delta));
        main.style.setProperty(cssVar, `${next}px`);
        controller.measure();
        controller.renderOverlay();
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        splitter.classList.remove("is-dragging");
      };
      splitter.classList.add("is-dragging");
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  };
  bind("splitter-sidebar", "--sidebar-width", 180, 420, false);
  bind("splitter-inspector", "--inspector-width", 220, 460, true);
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

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    /* fullscreen not available */
  }
}

function doUndo() {
  store.undo();
}

function doRedo() {
  store.redo();
}

function setupToolbar() {
  $("btn-projects").addEventListener("click", () =>
    openProjectsDialog({ projects, store, onFit: () => controller.fitToArtboard() }).then(() => updateProjectDisplay())
  );
  $("btn-import").addEventListener("click", () => openImportDialog({ store, controller }));
  $("btn-export").addEventListener("click", () => openExportDialog({ store }));
  $("btn-undo").addEventListener("click", doUndo);
  $("btn-redo").addEventListener("click", doRedo);
  $("btn-duplicate").addEventListener("click", runCommand(() => commands.duplicateSelection()));
  $("btn-delete").addEventListener("click", runCommand(() => commands.deleteSelection()));
  $("btn-group").addEventListener("click", runCommand(() => commands.groupSelection()));
  $("btn-ungroup").addEventListener("click", runCommand(() => commands.ungroupSelection()));
  for (const [id, op] of [["btn-union", "union"], ["btn-difference", "difference"], ["btn-intersection", "intersection"], ["btn-exclude", "xor"]]) {
    $(id).addEventListener("click", runCommand(() => commands.booleanOp(op)));
  }
  $("btn-zoom-out").addEventListener("click", () => controller.zoomBy(0.8));
  $("btn-zoom-in").addEventListener("click", () => controller.zoomBy(1.25));
  $("btn-zoom-reset").addEventListener("click", () => controller.setZoom(1));
  $("btn-fit").addEventListener("click", () => controller.fitToAll());
  $("btn-fit-artboard").addEventListener("click", () => controller.fitToArtboard());
  $("btn-fullscreen").addEventListener("click", toggleFullscreen);
  $("btn-toggle-grid").addEventListener("click", () => store.updateSettings({ grid: store.model.settings?.grid === false }));
  $("btn-toggle-rulers").addEventListener("click", () => store.updateSettings({ showRulers: store.model.settings?.showRulers === false }));
  $("btn-toggle-guides").addEventListener("click", () => store.updateSettings({ showGuides: store.model.settings?.showGuides === false }));
  const refreshCanvasSoon = () =>
    setTimeout(() => {
      controller.measure();
      controller.renderOverlay();
    }, 20);
  $("btn-toggle-sidebar").addEventListener("click", () => {
    panelPrefs.sidebar = $("studio-main").classList.contains("hide-sidebar");
    applyPanelVisibility();
    refreshCanvasSoon();
  });
  $("btn-toggle-inspector").addEventListener("click", () => {
    panelPrefs.inspector = $("studio-main").classList.contains("hide-inspector");
    applyPanelVisibility();
    refreshCanvasSoon();
  });
  $("btn-artboards").addEventListener("click", () => openArtboardsDialog({ store, controller }));
  $("btn-help").addEventListener("click", () => openHelpDialog());
  $("btn-empty-templates").addEventListener("click", () => openTemplatesDialog({ store, controller }));
  $("btn-empty-import").addEventListener("click", () => openImportDialog({ store, controller }));
  $("assets-search").addEventListener("input", (event) => {
    assetsQuery = event.target.value || "";
    renderAssets();
  });
  $("assets-fav-toggle").addEventListener("click", () => {
    assetFavoritesOnly = !assetFavoritesOnly;
    renderAssets();
  });
  $("assets-save-selection").addEventListener("click", saveSelectionAsAsset);
  $("btn-layer-up").addEventListener("click", runCommand(() => commands.bringForward()));
  $("btn-layer-down").addEventListener("click", runCommand(() => commands.sendBackward()));
  $("btn-layer-duplicate").addEventListener("click", runCommand(() => commands.duplicateSelection()));
  $("btn-layer-delete").addEventListener("click", runCommand(() => commands.deleteSelection()));
  const area = $("canvas-area");
  area.addEventListener("dragover", (event) => {
    if (event.dataTransfer && [...event.dataTransfer.types].includes("text/usad-asset")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  });
  area.addEventListener("drop", (event) => {
    const id = event.dataTransfer?.getData("text/usad-asset");
    if (!id) return;
    event.preventDefault();
    const asset = allAssets.find((item) => item.id === id);
    if (asset) insertAssetAt(asset, controller.pointer(event));
  });
}

function setupKeyboard() {
  document.addEventListener("keydown", (event) => {
    const typing = isTypingTarget(event.target);
    const modalOpen = Boolean(document.querySelector(".modal-overlay"));
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (key === "F1") {
      event.preventDefault();
      openHelpDialog();
      return;
    }
    if (key === "Escape") {
      if (modalOpen) return;
      if (controller.tool === "pen" && controller.pen.anchors.length) {
        controller.cancelPen();
        return;
      }
      if (controller.anchorState?.selected) {
        controller.anchorState.selected = null;
        controller.renderAnchorOverlay();
        return;
      }
      if (controller.tool !== "select") {
        controller.setTool("select");
        return;
      }
      controller.canvas.discardActiveObject();
      controller.canvas.requestRenderAll();
      controller.syncSelectionFromCanvas();
      return;
    }
    if (typing || modalOpen) return;
    if (ctrl && (key === "z" || key === "Z")) {
      event.preventDefault();
      if (event.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if (ctrl && (key === "y" || key === "Y")) {
      event.preventDefault();
      doRedo();
      return;
    }
    if (ctrl && (key === "s" || key === "S")) {
      event.preventDefault();
      projects.saveNow({ force: true }).catch(() => {});
      return;
    }
    if (ctrl && (key === "c" || key === "C")) {
      commands.copySelection();
      return;
    }
    if (ctrl && (key === "v" || key === "V")) {
      event.preventDefault();
      runCommand(() => commands.pasteClipboard())();
      return;
    }
    if (ctrl && (key === "d" || key === "D")) {
      event.preventDefault();
      runCommand(() => commands.duplicateSelection())();
      return;
    }
    if (ctrl && (key === "a" || key === "A")) {
      event.preventDefault();
      commands.selectAll();
      return;
    }
    if (ctrl && (key === "g" || key === "G")) {
      event.preventDefault();
      runCommand(() => (event.shiftKey ? commands.ungroupSelection() : commands.groupSelection()))();
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      if (controller.anchorState?.selected) {
        controller.deleteSelectedAnchor();
        return;
      }
      if (controller.canvas.getActiveObjects().length) {
        event.preventDefault();
        runCommand(() => commands.deleteSelection())();
      }
      return;
    }
    if (key === "Enter" && controller.tool === "pen") {
      controller.finishPen();
      return;
    }
    if (key.startsWith("Arrow")) {
      if (!controller.canvas.getActiveObjects().length) return;
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
      const dy = key === "ArrowUp" ? -step : key === "ArrowDown" ? step : 0;
      commands.nudge(dx, dy);
      return;
    }
    if (!ctrl) {
      const toolKey = key.toLowerCase();
      if (toolKey === "v") controller.setTool("select");
      else if (toolKey === "a") controller.setTool("direct");
      else if (toolKey === "h") controller.setTool("hand");
      else if (toolKey === "p") controller.setTool("pen");
      else if (toolKey === "b") controller.setTool("pencil");
      else if (key === "0") controller.fitToAll();
      else if (key === "1") controller.fitToArtboard();
      else if (key === "2") controller.fitToSelection();
      else if (key === "+" || key === "=") controller.zoomBy(1.2);
      else if (key === "-") controller.zoomBy(0.8);
    }
  });
}

async function init() {
  initUi({});
  setUiTranslator(t);
  initI18n();
  initTheme();
  injectIcons(document);

  store = new VectorStore();
  controller = new CanvasController({
    canvasArea: $("canvas-area"),
    fabricCanvasEl: $("canvas-fabric"),
    artboardCanvas: $("artboard-canvas"),
    guideCanvas: $("guide-canvas"),
    anchorOverlay: $("anchor-overlay"),
    anchorToolbar: $("anchor-toolbar"),
    rulerTop: $("ruler-top"),
    rulerLeft: $("ruler-left"),
    store,
    onToolChange: () => {
      updateToolTiles();
      updateToolbar();
    },
    onViewportChange: () => updateStatusBar()
  });
  await controller.init();
  commands = createCommands(controller);
  inspector = createInspector({ container: $("inspector-body"), store, controller, commands });
  layers = createLayersPanel({ listEl: $("layers-list"), searchEl: $("layers-search"), store, controller, commands });

  refreshAssetsList();
  renderTools();
  renderTemplates();
  renderAssets();
  setupTabs();
  setupSplitters();
  setupToolbar();
  setupImageInput();
  setupKeyboard();

  storage = new ProjectStorage({ dbName: "usad_vector", fallbackKey: "usad_vector" });
  projects = new ProjectService({
    storage,
    studio: "vector",
    format: "usad.vector/v1",
    defaultName: t("vector.untitled"),
    getData: () => store.model,
    setData: (data) => store.loadScene(data, { resetHistory: true, source: "load" }),
    createData: () => createVectorScene(t("vector.untitled")),
    onStatus: (state) => {
      saveState = state;
      updateStatusBar();
    },
    autosaveMs: 700
  });
  wireStore();
  applyPanelVisibility();
  window.addEventListener("resize", () => applyPanelVisibility());
  onThemeChange(() => controller.renderOverlay());
  onLanguageChange(() => {
    renderTools();
    renderTemplates();
    renderAssets();
    inspector.refresh();
    layers.refresh();
    updateAll();
  });

  await projects.init();
  loading = false;
  await rebuildFromModel({ fit: true });
  updateAll();

  window.usadStudio = { store, controller, projects, storage, commands, inspector, layers };
  document.documentElement.dataset.studioReady = "1";
}

init().catch((error) => {
  const message = messageFrom(error);
  notify(message, { kind: "error" });
  const fallback = document.getElementById("status-save");
  if (fallback) fallback.textContent = message;
});







