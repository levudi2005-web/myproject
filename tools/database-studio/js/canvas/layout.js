// Automatic diagram layout powered by ELK (elkjs) with a deterministic
// layered fallback when ELK is unavailable or fails on a graph.

import { measureNode } from "./render.js";

export const DIRECTIONS = ["RIGHT", "LEFT", "DOWN", "UP"];

function sizesFor(viewModel) {
  const sizes = new Map();
  for (const node of viewModel.nodes) sizes.set(node.id, measureNode(node, viewModel.view));
  return sizes;
}

function fallbackLayeredLayout(viewModel, sizes, direction) {
  const outgoing = new Map(viewModel.nodes.map((node) => [node.id, []]));
  const incoming = new Map(viewModel.nodes.map((node) => [node.id, []]));
  for (const edge of viewModel.edges) {
    if (edge.fromNode === edge.toNode) continue;
    if (!outgoing.has(edge.fromNode) || !incoming.has(edge.toNode)) continue;
    outgoing.get(edge.fromNode).push(edge.toNode);
    incoming.get(edge.toNode).push(edge.fromNode);
  }
  const layer = new Map();
  const queue = [];
  for (const node of viewModel.nodes) {
    if (!incoming.get(node.id).length) {
      layer.set(node.id, 0);
      queue.push(node.id);
    }
  }
  if (!queue.length && viewModel.nodes.length) {
    layer.set(viewModel.nodes[0].id, 0);
    queue.push(viewModel.nodes[0].id);
  }
  let guard = 0;
  while (queue.length && guard < 50000) {
    guard += 1;
    const id = queue.shift();
    const current = layer.get(id) || 0;
    for (const next of outgoing.get(id) || []) {
      const nextLayer = Math.max(layer.get(next) || 0, current + 1);
      if (layer.get(next) !== nextLayer) {
        layer.set(next, Math.min(nextLayer, viewModel.nodes.length));
        queue.push(next);
      }
    }
  }
  const byLayer = new Map();
  for (const node of viewModel.nodes) {
    const index = layer.get(node.id) || 0;
    if (!byLayer.has(index)) byLayer.set(index, []);
    byLayer.get(index).push(node);
  }
  const positions = {};
  const horizontal = direction === "RIGHT" || direction === "LEFT";
  const layers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  if (direction === "LEFT" || direction === "UP") layers.reverse();
  let cursor = 60;
  for (const layerIndex of layers) {
    const nodes = byLayer.get(layerIndex);
    let cross = 60;
    let maxCross = 0;
    for (const node of nodes) {
      const size = sizes.get(node.id);
      if (horizontal) {
        positions[node.id] = { x: cursor, y: cross };
        cross += size.height + 70;
        maxCross = Math.max(maxCross, size.width);
      } else {
        positions[node.id] = { x: cross, y: cursor };
        cross += size.width + 90;
        maxCross = Math.max(maxCross, size.height);
      }
    }
    cursor += maxCross + 140;
  }
  return positions;
}

/**
 * Computes node positions for a view-model.
 * @returns {Promise<{positions: Record<string,{x:number,y:number}>, engine: string, direction: string, error?: string}>}
 */
export async function computeLayout(viewModel, options = {}) {
  const direction = DIRECTIONS.includes(options.direction) ? options.direction : "RIGHT";
  const sizes = sizesFor(viewModel);
  let elk = null;
  try {
    if (typeof options.elkFactory === "function") elk = options.elkFactory();
    else if (typeof globalThis.ELK === "function") elk = new globalThis.ELK();
  } catch {
    elk = null;
  }
  if (!elk) {
    return { positions: fallbackLayeredLayout(viewModel, sizes, direction), engine: "fallback", direction, error: "ELK unavailable" };
  }

  try {
    const seenEdges = new Set();
    const edges = [];
    for (const edge of viewModel.edges) {
      if (edge.fromNode === edge.toNode) continue;
      const key = `${edge.fromNode}->${edge.toNode}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      edges.push({ id: `edge_${edges.length}`, sources: [edge.fromNode], targets: [edge.toNode] });
    }
    const graph = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.spacing.nodeNode": "70",
        "elk.layered.spacing.nodeNodeBetweenLayers": "120",
        "elk.spacing.edgeNode": "36",
        "elk.spacing.edgeEdge": "20",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
        "elk.padding": "[top=40,left=40,bottom=40,right=40]",
        "elk.layered.cycleBreaking.strategy": "GREEDY"
      },
      children: viewModel.nodes.map((node) => {
        const size = sizes.get(node.id);
        return { id: node.id, width: size.width, height: size.height };
      }),
      edges
    };
    const laid = await elk.layout(graph);
    const positions = {};
    for (const child of laid.children || []) {
      positions[child.id] = { x: Math.round(child.x || 0), y: Math.round(child.y || 0) };
    }
    for (const node of viewModel.nodes) {
      if (!positions[node.id]) positions[node.id] = { x: 80, y: 80 };
    }
    return { positions, engine: "elkjs", direction };
  } catch (error) {
    return {
      positions: fallbackLayeredLayout(viewModel, sizes, direction),
      engine: "fallback",
      direction,
      error: String(error?.message || error)
    };
  }
}
