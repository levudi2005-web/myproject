// Diagram store: model + selection + history + clipboard. UI-agnostic and DOM-free.

import { HistoryManager } from "../../_shared/js/history.js";
import { clone } from "../../_shared/js/util.js";
import { createModel, addNode, addEdge, getNode, getEdge, nextId, removeElements, duplicateElements, sanitizeImportedModel } from "./model.js";
import { SHAPES, safeColor } from "./shapes.js";
import { autoLayout } from "./layout.js";
import { buildTemplate } from "./templates.js";

export function selKey(kind, id) {
  return `${kind}:${id}`;
}

export function parseSelKey(key) {
  const text = String(key);
  const index = text.indexOf(":");
  return { kind: text.slice(0, index), id: text.slice(index + 1) };
}

const NODE_PATCH_KEYS = ["label", "x", "y", "w", "h", "fill", "stroke", "textColor", "fontSize", "locked", "type"];
const EDGE_PATCH_KEYS = ["label", "color", "width", "style", "routing", "arrowStart", "arrowEnd", "fromSide", "toSide", "waypoints"];

function pickPatch(patch, keys) {
  const out = {};
  for (const key of keys) {
    if (patch[key] !== undefined) out[key] = patch[key];
  }
  return out;
}

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export class DiagramStore {
  constructor() {
    this.model = createModel();
    this.selection = new Set();
    this.clipboard = null;
    this.listeners = new Map();
    this.history = new HistoryManager({ limit: 100 });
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

  notifyModel() {
    this.emit("model");
  }

  commit(labelKey, mutator, options = {}) {
    const before = clone(this.model);
    const result = mutator(this.model);
    this.history.record({ labelKey, before, after: this.model, mergeKey: options.mergeKey || null });
    if (options.selection !== undefined) this.selection = new Set(options.selection);
    this.pruneSelection();
    this.emit("model");
    this.emit("selection");
    return result;
  }

  commitSnapshot(labelKey, before, options = {}) {
    this.history.record({ labelKey, before, after: this.model, mergeKey: options.mergeKey || null });
    if (options.selection !== undefined) this.selection = new Set(options.selection);
    this.pruneSelection();
    this.emit("model");
    this.emit("selection");
  }

  loadModel(model, { resetHistory = true, labelKey = "history.import" } = {}) {
    this.model = clone(model);
    this.selection.clear();
    if (resetHistory) this.history.reset(this.model, "history.initial");
    else this.history.record({ labelKey, before: createModel(), after: this.model });
    this.emit("model");
    this.emit("selection");
  }

  undo() {
    const entry = this.history.undo();
    if (!entry) return false;
    this.model = entry.state;
    this.pruneSelection();
    this.emit("model");
    this.emit("selection");
    return true;
  }

  redo() {
    const entry = this.history.redo();
    if (!entry) return false;
    this.model = entry.state;
    this.pruneSelection();
    this.emit("model");
    this.emit("selection");
    return true;
  }

  pruneSelection() {
    const alive = new Set();
    for (const node of this.model.nodes) alive.add(selKey("node", node.id));
    for (const edge of this.model.edges) alive.add(selKey("edge", edge.id));
    for (const key of [...this.selection]) {
      if (!alive.has(key)) this.selection.delete(key);
    }
  }

  setSelection(keys) {
    this.selection = new Set(keys);
    this.pruneSelection();
    this.emit("selection");
  }

  toggleSelection(key) {
    if (this.selection.has(key)) this.selection.delete(key);
    else this.selection.add(key);
    this.emit("selection");
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit("selection");
  }

  selectAll() {
    const keys = [...this.model.nodes.map((n) => selKey("node", n.id)), ...this.model.edges.map((e) => selKey("edge", e.id))];
    this.setSelection(keys);
  }

  addNodeAt(type, x, y, label = "") {
    let created = null;
    this.commit("history.add", (model) => {
      created = addNode(model, { type, x, y, label });
    });
    if (created) this.setSelection([selKey("node", created.id)]);
    return created;
  }

  connect(fromId, toId, overrides = {}) {
    let edge = null;
    this.commit("history.connect", (model) => {
      edge = addEdge(model, fromId, toId, overrides);
    });
    if (edge) this.setSelection([selKey("edge", edge.id)]);
    return edge;
  }
  selectedElements() {
    const nodes = [];
    const edges = [];
    for (const key of this.selection) {
      const { kind, id } = parseSelKey(key);
      if (kind === "node") {
        const node = getNode(this.model, id);
        if (node) nodes.push(node);
      } else if (kind === "edge") {
        const edge = getEdge(this.model, id);
        if (edge) edges.push(edge);
      }
    }
    return { nodes, edges };
  }

  updateSelection(patch, { labelKey = "history.property", mergeKey = null, target = "both" } = {}) {
    if (!this.selection.size) return;
    this.commit(
      labelKey,
      (model) => {
        for (const key of this.selection) {
          const { kind, id } = parseSelKey(key);
          if (kind === "node" && target !== "edge") {
            const node = getNode(model, id);
            if (node) Object.assign(node, sanitizeNodePatch(patch, node));
          } else if (kind === "edge" && target !== "node") {
            const edge = getEdge(model, id);
            if (edge) Object.assign(edge, sanitizeEdgePatch(patch, edge));
          }
        }
      },
      { mergeKey }
    );
  }

  updateNode(id, patch, options = {}) {
    const node = getNode(this.model, id);
    if (!node) return;
    this.commit(
      options.labelKey || "history.property",
      (model) => {
        const target = getNode(model, id);
        if (target) Object.assign(target, sanitizeNodePatch(patch, target));
      },
      { mergeKey: options.mergeKey || null }
    );
  }

  updateEdge(id, patch, options = {}) {
    const edge = getEdge(this.model, id);
    if (!edge) return;
    this.commit(
      options.labelKey || "history.property",
      (model) => {
        const target = getEdge(model, id);
        if (target) Object.assign(target, sanitizeEdgePatch(patch, target));
      },
      { mergeKey: options.mergeKey || null }
    );
  }

  deleteSelection() {
    if (!this.selection.size) return false;
    this.commit("history.delete", (model) => removeElements(model, this.selection), { selection: [] });
    return true;
  }

  duplicateSelection() {
    if (!this.selection.size) return false;
    let selection = new Set();
    this.commit(
      "history.duplicate",
      (model) => {
        selection = duplicateElements(model, this.selection).selection;
      },
      { selection: [] }
    );
    this.setSelection(selection);
    return true;
  }
  copySelection() {
    const nodes = [];
    const nodeIds = new Set();
    for (const key of this.selection) {
      const { kind, id } = parseSelKey(key);
      if (kind !== "node") continue;
      const node = getNode(this.model, id);
      if (node) {
        nodes.push(clone(node));
        nodeIds.add(id);
      }
    }
    const edges = [];
    for (const key of this.selection) {
      const { kind, id } = parseSelKey(key);
      if (kind !== "edge") continue;
      const edge = getEdge(this.model, id);
      if (edge && nodeIds.has(edge.from) && nodeIds.has(edge.to)) edges.push(clone(edge));
    }
    if (!nodes.length) return false;
    this.clipboard = { nodes, edges };
    return true;
  }

  pasteClipboard(offset = 28) {
    if (!this.clipboard || !this.clipboard.nodes.length) return false;
    const pastedSelection = new Set();
    this.commit("history.paste", (model) => {
      const idMap = new Map();
      for (const node of this.clipboard.nodes) {
        const copy = { ...clone(node), id: nextId(model, "n"), x: node.x + offset, y: node.y + offset };
        model.nodes.push(copy);
        idMap.set(node.id, copy.id);
        pastedSelection.add(selKey("node", copy.id));
      }
      for (const edge of this.clipboard.edges) {
        const from = idMap.get(edge.from);
        const to = idMap.get(edge.to);
        if (!from || !to) continue;
        const copy = { ...clone(edge), id: nextId(model, "e"), from, to };
        model.edges.push(copy);
        pastedSelection.add(selKey("edge", copy.id));
      }
    });
    this.setSelection(pastedSelection);
    return true;
  }

  updateSettings(patch) {
    this.commit(
      "history.property",
      (model) => {
        model.settings = { ...model.settings, ...patch };
      },
      { mergeKey: "settings" }
    );
  }

  updateMeta(patch) {
    this.commit(
      "history.rename",
      (model) => {
        model.meta = { ...model.meta, ...patch };
      },
      { mergeKey: "meta" }
    );
  }

  applyTemplate(id, lang = "vi") {
    const template = buildTemplate(id, lang);
    if (!template) return false;
    this.commit(
      "history.template",
      (model) => {
        model.meta = { name: template.meta.name || "", category: template.meta.category || "general" };
        model.settings = { ...template.settings };
        model.nodes = template.nodes;
        model.edges = template.edges;
      },
      { selection: [] }
    );
    return true;
  }

  importModel(data) {
    const model = sanitizeImportedModel(data);
    this.loadModel(model, { resetHistory: false, labelKey: "history.import" });
    return model;
  }

  runAutoLayout(direction) {
    let result = null;
    this.commit("history.layout", (model) => {
      result = autoLayout(model, { direction });
    });
    return result;
  }
}

function sanitizeNodePatch(patch, node) {
  const clean = pickPatch(patch, NODE_PATCH_KEYS);
  if (clean.w !== undefined) clean.w = clampNumber(clean.w, 24, 2400, node.w);
  if (clean.h !== undefined) clean.h = clampNumber(clean.h, 24, 2400, node.h);
  if (clean.x !== undefined) clean.x = clampNumber(clean.x, -100000, 100000, node.x);
  if (clean.y !== undefined) clean.y = clampNumber(clean.y, -100000, 100000, node.y);
  if (clean.fontSize !== undefined) clean.fontSize = clampNumber(clean.fontSize, 8, 48, node.fontSize);
  if (clean.label !== undefined) clean.label = String(clean.label).slice(0, 300);
  if (clean.fill !== undefined) clean.fill = safeColor(clean.fill, node.fill);
  if (clean.stroke !== undefined) clean.stroke = safeColor(clean.stroke, node.stroke);
  if (clean.textColor !== undefined) clean.textColor = safeColor(clean.textColor, node.textColor);
  if (clean.type !== undefined && !SHAPES[clean.type]) delete clean.type;
  if (clean.locked !== undefined) clean.locked = Boolean(clean.locked);
  return clean;
}

function sanitizeEdgePatch(patch, edge) {
  const clean = pickPatch(patch, EDGE_PATCH_KEYS);
  if (clean.width !== undefined) clean.width = clampNumber(clean.width, 0.5, 12, edge.width);
  if (clean.label !== undefined) clean.label = String(clean.label).slice(0, 160);
  if (clean.color !== undefined) clean.color = safeColor(clean.color, edge.color);
  if (clean.style !== undefined && !["solid", "dashed", "dotted"].includes(clean.style)) delete clean.style;
  if (clean.routing !== undefined && !["straight", "orthogonal", "curved"].includes(clean.routing)) delete clean.routing;
  if (clean.arrowStart !== undefined) clean.arrowStart = Boolean(clean.arrowStart);
  if (clean.arrowEnd !== undefined) clean.arrowEnd = Boolean(clean.arrowEnd);
  for (const sideKey of ["fromSide", "toSide"]) {
    if (clean[sideKey] === undefined) continue;
    if (clean[sideKey] === null || clean[sideKey] === "") delete clean[sideKey];
    else if (!["top", "right", "bottom", "left"].includes(clean[sideKey])) delete clean[sideKey];
  }
  if (clean.waypoints !== undefined) {
    if (!Array.isArray(clean.waypoints)) delete clean.waypoints;
    else {
      clean.waypoints = clean.waypoints
        .filter((point) => point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)))
        .slice(0, 16)
        .map((point) => ({ x: clampNumber(point.x, -100000, 100000, 0), y: clampNumber(point.y, -100000, 100000, 0) }));
    }
  }
  return clean;
}

