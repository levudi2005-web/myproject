// Diagram data model and pure mutation helpers.
// Format: usad.diagram/v1  { meta, settings, nodes[], edges[] }

import { clone } from "../../_shared/js/util.js";
import { SHAPES, EDGE_STYLES, EDGE_ROUTINGS, createNodeDefaults, safeColor, DEFAULT_EDGE_COLOR, DEFAULT_TEXT_COLOR } from "./shapes.js";
import { nodesBounds, edgeGeometry, normalizeWaypoints } from "./geometry.js";

const SIDES = ["top", "right", "bottom", "left"];

export const DIAGRAM_FORMAT = "usad.diagram/v1";
export const MAX_NODES = 4000;
export const MAX_EDGES = 8000;

export function createModel(overrides = {}) {
  return {
    format: DIAGRAM_FORMAT,
    meta: {
      name: overrides.meta?.name || "",
      category: overrides.meta?.category || "general"
    },
    settings: {
      grid: true,
      snap: 8,
      gridSize: 22,
      layoutDirection: "TB",
      ...(overrides.settings || {})
    },
    nodes: overrides.nodes || [],
    edges: overrides.edges || []
  };
}

export function getNode(model, id) {
  return model.nodes.find((node) => node.id === id) || null;
}

export function getEdge(model, id) {
  return model.edges.find((edge) => edge.id === id) || null;
}

export function nextId(model, prefix) {
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.edges.map((e) => e.id)]);
  let index = model.nodes.length + model.edges.length + 1;
  let candidate = `${prefix}_${index}`;
  while (taken.has(candidate)) {
    index += 1;
    candidate = `${prefix}_${index}`;
  }
  return candidate;
}

export function addNode(model, { type = "rect", x = 0, y = 0, label = "", w, h, fill, stroke, textColor, fontSize, id } = {}) {
  const def = SHAPES[type] ? type : "rect";
  const node = createNodeDefaults(def, {
    id: id || nextId(model, "n"),
    label,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    w,
    h,
    fill,
    stroke,
    textColor,
    fontSize
  });
  model.nodes.push(node);
  return node;
}

export function addEdge(model, from, to, overrides = {}) {
  if (!getNode(model, from) || !getNode(model, to)) return null;
  if (overrides.unique !== false && !overrides.allowParallel) {
    const duplicate = model.edges.find((edge) => edge.from === from && edge.to === to && edge.routing === (overrides.routing || "straight"));
    if (duplicate) return duplicate;
  }
  const waypoints = normalizeWaypoints(overrides.waypoints);
  const edge = {
    id: overrides.id || nextId(model, "e"),
    from,
    to,
    label: String(overrides.label || "").slice(0, 120),
    color: safeColor(overrides.color, DEFAULT_EDGE_COLOR),
    width: Number.isFinite(overrides.width) ? overrides.width : 1.8,
    style: EDGE_STYLES.includes(overrides.style) ? overrides.style : "solid",
    routing: EDGE_ROUTINGS.includes(overrides.routing) ? overrides.routing : "straight",
    arrowStart: Boolean(overrides.arrowStart),
    arrowEnd: overrides.arrowEnd === undefined ? true : Boolean(overrides.arrowEnd),
    ...(SIDES.includes(overrides.fromSide) ? { fromSide: overrides.fromSide } : {}),
    ...(SIDES.includes(overrides.toSide) ? { toSide: overrides.toSide } : {}),
    ...(waypoints.length ? { waypoints } : {})
  };
  model.edges.push(edge);
  return edge;
}
export function removeElements(model, selection) {
  const nodeIds = new Set();
  const edgeIds = new Set();
  for (const key of selection) {
    const [kind, id] = String(key).split(":");
    if (kind === "node") nodeIds.add(id);
    if (kind === "edge") edgeIds.add(id);
  }
  const beforeNodes = model.nodes.length;
  const beforeEdges = model.edges.length;
  model.nodes = model.nodes.filter((node) => !nodeIds.has(node.id));
  model.edges = model.edges.filter((edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.from) && !nodeIds.has(edge.to));
  return { nodes: beforeNodes - model.nodes.length, edges: beforeEdges - model.edges.length };
}

export function duplicateElements(model, selection, offset = 26) {
  const newNodeIds = new Map();
  const created = [];
  const newSelection = new Set();
  for (const key of selection) {
    const [kind, id] = String(key).split(":");
    if (kind !== "node") continue;
    const source = getNode(model, id);
    if (!source) continue;
    const copy = { ...clone(source), id: nextId(model, "n"), x: source.x + offset, y: source.y + offset };
    model.nodes.push(copy);
    newNodeIds.set(source.id, copy.id);
    created.push(copy);
    newSelection.add(`node:${copy.id}`);
  }
  for (const key of selection) {
    const [kind, id] = String(key).split(":");
    if (kind !== "edge") continue;
    const source = getEdge(model, id);
    if (!source) continue;
    const from = newNodeIds.get(source.from);
    const to = newNodeIds.get(source.to);
    if (!from || !to) continue;
    const copy = { ...clone(source), id: nextId(model, "e"), from, to };
    model.edges.push(copy);
    newSelection.add(`edge:${copy.id}`);
  }
  return { created, selection: newSelection };
}

export function selectionBounds(model, selection) {
  const nodes = [];
  for (const key of selection) {
    const [kind, id] = String(key).split(":");
    if (kind !== "node") continue;
    const node = getNode(model, id);
    if (node) nodes.push(node);
  }
  return nodesBounds(nodes);
}

export function modelBounds(model, padding = 48) {
  const box = nodesBounds(model.nodes);
  if (!box) return null;
  return { x: box.x - padding, y: box.y - padding, w: box.w + padding * 2, h: box.h + padding * 2 };
}

export function edgeGeometryFor(model, edge) {
  return edgeGeometry(edge, getNode(model, edge.from), getNode(model, edge.to));
}

export function sanitizeImportedModel(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw Object.assign(new Error("invalid_file"), { code: "invalid_file" });
  }
  if (data.nodes.length > MAX_NODES || data.edges.length > MAX_EDGES) {
    throw Object.assign(new Error("too_large"), { code: "too_large" });
  }
  const model = createModel({
    meta: {
      name: String(data.meta?.name || "").slice(0, 120),
      category: String(data.meta?.category || "general").slice(0, 32)
    },
    settings: {
      grid: data.settings?.grid !== false,
      snap: clampNumber(data.settings?.snap, 0, 64, 8),
      gridSize: clampNumber(data.settings?.gridSize, 8, 80, 22),
      layoutDirection: ["TB", "LR", "BT", "RL"].includes(data.settings?.layoutDirection) ? data.settings.layoutDirection : "TB"
    }
  });
  const usedIds = new Set();
  for (const raw of data.nodes) {
    if (!raw || typeof raw !== "object") continue;
    const type = SHAPES[raw.type] ? raw.type : "rect";
    let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 64) : `n_${usedIds.size + 1}`;
    while (usedIds.has(id)) id = `${id}_${usedIds.size + 1}`;
    usedIds.add(id);
    model.nodes.push(
      createNodeDefaults(type, {
        id,
        label: String(raw.label ?? "").slice(0, 300),
        x: clampNumber(raw.x, -100000, 100000, 0),
        y: clampNumber(raw.y, -100000, 100000, 0),
        w: clampNumber(raw.w, 24, 2400, SHAPES[type].w),
        h: clampNumber(raw.h, 24, 2400, SHAPES[type].h),
        fill: safeColor(raw.fill, SHAPES[type].fill),
        stroke: safeColor(raw.stroke, SHAPES[type].stroke),
        textColor: safeColor(raw.textColor, DEFAULT_TEXT_COLOR),
        fontSize: clampNumber(raw.fontSize, 8, 48, 13),
        locked: Boolean(raw.locked)
      })
    );
  }
  const nodeIds = new Set(model.nodes.map((node) => node.id));
  const edgeIds = new Set();
  for (const raw of data.edges) {
    if (!raw || typeof raw !== "object") continue;
    if (!nodeIds.has(raw.from) || !nodeIds.has(raw.to)) continue;
    let id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 64) : `e_${edgeIds.size + 1}`;
    while (edgeIds.has(id)) id = `${id}_${edgeIds.size + 1}`;
    edgeIds.add(id);
    const waypoints = normalizeWaypoints(raw.waypoints);
    model.edges.push({
      id,
      from: raw.from,
      to: raw.to,
      label: String(raw.label ?? "").slice(0, 160),
      color: safeColor(raw.color, DEFAULT_EDGE_COLOR),
      width: clampNumber(raw.width, 0.5, 12, 1.8),
      style: EDGE_STYLES.includes(raw.style) ? raw.style : "solid",
      routing: EDGE_ROUTINGS.includes(raw.routing) ? raw.routing : "straight",
      arrowStart: Boolean(raw.arrowStart),
      arrowEnd: raw.arrowEnd === undefined ? true : Boolean(raw.arrowEnd),
      ...(SIDES.includes(raw.fromSide) ? { fromSide: raw.fromSide } : {}),
      ...(SIDES.includes(raw.toSide) ? { toSide: raw.toSide } : {}),
      ...(waypoints.length ? { waypoints } : {})
    });
  }
  return model;
}

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

