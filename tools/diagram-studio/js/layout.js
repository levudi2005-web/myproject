// Auto layout: dagre when available, deterministic layered fallback otherwise.
// Pure function: mutates node x/y on the supplied model and returns metadata.

export const LAYOUT_DIRECTIONS = ["TB", "LR", "BT", "RL"];

export function autoLayout(model, options = {}) {
  const direction = LAYOUT_DIRECTIONS.includes(options.direction) ? options.direction : model.settings?.layoutDirection || "TB";
  const nodesep = Number.isFinite(options.nodesep) ? options.nodesep : 46;
  const ranksep = Number.isFinite(options.ranksep) ? options.ranksep : 74;
  const dagreLib = options.dagreLib !== undefined ? options.dagreLib : globalThis.dagre;
  const prefer = options.engine || "auto";
  if (!model.nodes.length) return { engine: "none", moved: 0 };

  const usableDagre = prefer !== "simple" && dagreLib && dagreLib.graphlib && typeof dagreLib.layout === "function";
  if (usableDagre) {
    try {
      const engine = dagreLayout(model, { direction, nodesep, ranksep, dagreLib });
      normalizeOrigin(model, 40);
      model.settings = { ...(model.settings || {}), layoutDirection: direction };
      return { engine, moved: model.nodes.length };
    } catch (error) {
      // fall through to the built-in layout
    }
  }
  simpleLayout(model, { direction, nodesep, ranksep });
  normalizeOrigin(model, 40);
  model.settings = { ...(model.settings || {}), layoutDirection: direction };
  return { engine: "simple", moved: model.nodes.length };
}

function dagreLayout(model, { direction, nodesep, ranksep, dagreLib }) {
  const graph = new dagreLib.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: direction, nodesep, ranksep, marginx: 20, marginy: 20 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of model.nodes) {
    graph.setNode(node.id, { width: node.w, height: node.h });
  }
  for (const edge of model.edges) {
    if (edge.from === edge.to) continue;
    graph.setEdge(edge.from, edge.to, {}, edge.id);
  }
  dagreLib.layout(graph);
  for (const node of model.nodes) {
    const pos = graph.node(node.id);
    if (!pos) continue;
    node.x = Math.round((pos.x - node.w / 2) * 10) / 10;
    node.y = Math.round((pos.y - node.h / 2) * 10) / 10;
  }
  return "dagre";
}

export function computeRanks(model) {
  const order = model.nodes.map((node) => node.id);
  const index = new Map(order.map((id, i) => [id, i]));
  const outgoing = new Map(order.map((id) => [id, []]));
  const incoming = new Map(order.map((id) => [id, []]));
  for (const edge of model.edges) {
    if (!index.has(edge.from) || !index.has(edge.to) || edge.from === edge.to) continue;
    outgoing.get(edge.from).push(edge.to);
    incoming.get(edge.to).push(edge.from);
  }
  const rank = new Map(order.map((id) => [id, 0]));
  const indegree = new Map(order.map((id) => [id, incoming.get(id).length]));
  const queue = order.filter((id) => indegree.get(id) === 0);
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    seen.add(id);
    for (const next of outgoing.get(id)) {
      rank.set(next, Math.max(rank.get(next), rank.get(id) + 1));
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  // Nodes stuck in cycles receive a rank after their deepest known predecessor.
  for (const id of order) {
    if (seen.has(id)) continue;
    let best = 0;
    for (const prev of incoming.get(id)) {
      if (seen.has(prev)) best = Math.max(best, rank.get(prev) + 1);
    }
    rank.set(id, best);
    seen.add(id);
  }
  return { rank, order };
}

function simpleLayout(model, { direction, nodesep, ranksep }) {
  const { rank } = computeRanks(model);
  const layers = new Map();
  for (const node of model.nodes) {
    const r = rank.get(node.id) || 0;
    if (!layers.has(r)) layers.set(r, []);
    layers.get(r).push(node);
  }
  const vertical = direction === "TB" || direction === "BT";
  const ranks = [...layers.keys()].sort((a, b) => a - b);
  let mainCursor = 0;
  const placed = [];
  for (const r of ranks) {
    const layer = layers.get(r);
    const thickness = Math.max(...layer.map((node) => (vertical ? node.h : node.w)));
    const spread = layer.reduce((sum, node) => sum + (vertical ? node.w : node.h), 0) + nodesep * (layer.length - 1);
    let cross = -spread / 2;
    for (const node of layer) {
      const main = mainCursor + (thickness - (vertical ? node.h : node.w)) / 2;
      const crossPos = cross;
      const width = vertical ? node.w : node.h;
      let x = vertical ? crossPos : main;
      let y = vertical ? main : crossPos;
      if (direction === "BT" || direction === "RL") {
        if (vertical) y = -y - node.h;
        else x = -x - node.w;
      }
      placed.push({ node, x, y });
      cross += width + nodesep;
    }
    mainCursor += thickness + ranksep;
  }
  for (const item of placed) {
    item.node.x = Math.round(item.x * 10) / 10;
    item.node.y = Math.round(item.y * 10) / 10;
  }
}

function normalizeOrigin(model, margin) {
  if (!model.nodes.length) return;
  const minX = Math.min(...model.nodes.map((node) => node.x));
  const minY = Math.min(...model.nodes.map((node) => node.y));
  const dx = margin - minX;
  const dy = margin - minY;
  for (const node of model.nodes) {
    node.x = Math.round((node.x + dx) * 10) / 10;
    node.y = Math.round((node.y + dy) * 10) / 10;
  }
}
