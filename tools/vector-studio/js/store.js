// Vector Studio store: scene model, selection and snapshot history.
// UI-agnostic and DOM-free; the canvas controller pushes Fabric snapshots here.

import { HistoryManager } from "../../_shared/js/history.js";
import { clone, uid } from "../../_shared/js/util.js";
import {
  createScene,
  createArtboard,
  sanitizeScene,
  findArtboard,
  activeArtboard,
  nextArtboardPlacement,
  DEFAULT_SETTINGS,
  ARTBOARD_PRESETS
} from "./model.js";

export function createVectorScene(name = "") {
  return createScene(name);
}

export class VectorStore {
  constructor() {
    this.model = createScene();
    this.selection = new Set();
    this.listeners = new Map();
    this.history = new HistoryManager({ limit: 60 });
    this.history.onChange(() => this.emit("history"));
    this.history.reset(this.model, "history.initial");
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload = null) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch {
        /* listeners must never break the store */
      }
    }
  }

  loadScene(input, { resetHistory = true, source = "load" } = {}) {
    this.model = sanitizeScene(input);
    this.selection.clear();
    if (resetHistory) this.history.reset(this.model, "history.initial");
    else this.history.record({ labelKey: "history.import", before: createScene(), after: this.model });
    this.emit("restore", { source });
    this.emit("selection");
    this.emit("history");
  }

  // Called by the canvas controller after Fabric mutations finish.
  capture(labelKey, objects, { mergeKey = null, source = "edit" } = {}) {
    const before = clone(this.model);
    this.model = { ...this.model, objects: clone(objects) };
    this.history.record({ labelKey, before, after: this.model, mergeKey });
    this.pruneSelection();
    this.emit("objects", { labelKey, source });
    this.emit("history");
  }

  commitModel(labelKey, mutator, { mergeKey = null } = {}) {
    const before = clone(this.model);
    const next = clone(this.model);
    mutator(next);
    this.model = next;
    this.history.record({ labelKey, before, after: this.model, mergeKey });
    this.emit("model");
    this.emit("history");
  }

  // Replaces scene content (template apply, JSON import) and asks the canvas to rebuild.
  commitAndRestore(labelKey, mutator) {
    const before = clone(this.model);
    const next = clone(this.model);
    mutator(next);
    this.model = next;
    this.history.record({ labelKey, before, after: this.model });
    this.selection.clear();
    this.emit("restore", { source: "edit" });
    this.emit("selection");
    this.emit("history");
  }

  undo() {
    const entry = this.history.undo();
    if (!entry) return false;
    this.model = entry.state;
    this.pruneSelection();
    this.emit("restore", { source: "history" });
    this.emit("selection");
    return true;
  }

  redo() {
    const entry = this.history.redo();
    if (!entry) return false;
    this.model = entry.state;
    this.pruneSelection();
    this.emit("restore", { source: "history" });
    this.emit("selection");
    return true;
  }

  // ---- selection ----------------------------------------------------------

  setSelection(ids) {
    // The canvas only reports live objects; pruning happens when the model
    // changes (undo/redo/load/commit) so freshly drawn objects keep selection.
    this.selection = new Set(ids);
    this.emit("selection");
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit("selection");
  }

  pruneSelection() {
    const alive = new Set();
    const collect = (list) => {
      for (const obj of list || []) {
        if (obj?.id) alive.add(obj.id);
        if (obj?.type === "group" && Array.isArray(obj.objects)) collect(obj.objects);
      }
    };
    collect(this.model.objects);
    for (const id of [...this.selection]) {
      if (!alive.has(id)) this.selection.delete(id);
    }
  }

  selectedObjects() {
    const wanted = this.selection;
    return (this.model.objects || []).filter((obj) => wanted.has(obj.id));
  }

  // ---- settings / meta ----------------------------------------------------

  updateSettings(patch) {
    this.commitModel(
      "history.property",
      (model) => {
        model.settings = { ...DEFAULT_SETTINGS, ...model.settings, ...patch };
      },
      { mergeKey: "settings" }
    );
  }

  updateMeta(patch) {
    this.commitModel(
      "history.rename",
      (model) => {
        model.meta = { ...model.meta, ...patch };
      },
      { mergeKey: "meta" }
    );
  }

  // ---- artboards ----------------------------------------------------------

  setActiveArtboard(id) {
    if (!findArtboard(this.model, id)) return false;
    if (this.model.activeArtboardId === id) return true;
    this.model = { ...this.model, activeArtboardId: id };
    this.emit("artboard");
    return true;
  }

  addArtboard({ name = "", w = 1000, h = 700, background = "#ffffff", presetId = "custom" } = {}) {
    let created = null;
    this.commitModel("history.artboard", (model) => {
      const preset = ARTBOARD_PRESETS.find((item) => item.id === presetId);
      const width = preset && presetId !== "custom" ? preset.w : w;
      const height = preset && presetId !== "custom" ? preset.h : h;
      const placement = nextArtboardPlacement(model, width, height);
      const artboard = createArtboard({
        name: name || `Artboard ${model.artboards.length + 1}`,
        x: placement.x,
        y: placement.y,
        w: width,
        h: height,
        background
      });
      model.artboards.push(artboard);
      model.activeArtboardId = artboard.id;
      created = artboard;
    });
    this.emit("artboard");
    return created;
  }

  updateArtboard(id, patch, { mergeKey = null } = {}) {
    this.commitModel(
      "history.artboard",
      (model) => {
        const artboard = findArtboard(model, id);
        if (!artboard) return;
        if (patch.name !== undefined) artboard.name = String(patch.name).slice(0, 80);
        if (patch.w !== undefined) artboard.w = Math.max(16, Math.min(20000, Number(patch.w) || artboard.w));
        if (patch.h !== undefined) artboard.h = Math.max(16, Math.min(20000, Number(patch.h) || artboard.h));
        if (patch.x !== undefined) artboard.x = Number(patch.x) || 0;
        if (patch.y !== undefined) artboard.y = Number(patch.y) || 0;
        if (patch.background !== undefined) artboard.background = patch.background;
      },
      { mergeKey }
    );
    this.emit("artboard");
  }

  deleteArtboard(id) {
    let nextActive = null;
    this.commitModel("history.artboard", (model) => {
      if (model.artboards.length <= 1) return;
      model.artboards = model.artboards.filter((artboard) => artboard.id !== id);
      if (model.activeArtboardId === id) model.activeArtboardId = model.artboards[0].id;
      nextActive = model.activeArtboardId;
    });
    this.emit("artboard");
    return nextActive;
  }

  duplicateArtboard(id) {
    let copy = null;
    this.commitModel("history.artboard", (model) => {
      const source = findArtboard(model, id);
      if (!source) return;
      const placement = nextArtboardPlacement(model, source.w, source.h);
      copy = createArtboard({
        name: `${source.name} copy`,
        x: placement.x,
        y: placement.y,
        w: source.w,
        h: source.h,
        background: source.background
      });
      model.artboards.push(copy);
      const inside = [];
      for (const obj of model.objects) {
        if (typeof obj.left !== "number" || typeof obj.top !== "number") continue;
        const cx = obj.left + (obj.width || 0) * (obj.scaleX || 1) * 0.5;
        const cy = obj.top + (obj.height || 0) * (obj.scaleY || 1) * 0.5;
        if (cx >= source.x && cx <= source.x + source.w && cy >= source.y && cy <= source.y + source.h) {
          const copyObj = clone(obj);
          copyObj.id = uid("obj");
          copyObj.left = copyObj.left + (copy.x - source.x);
          copyObj.top = copyObj.top + (copy.y - source.y);
          inside.push(copyObj);
        }
      }
      model.objects.push(...inside);
      model.activeArtboardId = copy.id;
    });
    this.emit("artboard");
    return copy;
  }

  reorderArtboard(id, direction) {
    this.commitModel("history.artboard", (model) => {
      const index = model.artboards.findIndex((artboard) => artboard.id === id);
      const target = index + (direction === "up" ? -1 : 1);
      if (index < 0 || target < 0 || target >= model.artboards.length) return;
      const [item] = model.artboards.splice(index, 1);
      model.artboards.splice(target, 0, item);
    });
    this.emit("artboard");
  }

  currentArtboard() {
    return activeArtboard(this.model);
  }
}
