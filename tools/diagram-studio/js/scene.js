// Scene tree builder: nodes/edges -> plain object tree (DOM-free, testable).

import { wrapLabel, edgeGeometry, edgeMidpoint, arrowPolygon } from "./geometry.js";
import { shapeElements } from "./scene-shapes.js";
import { FONT_STACK } from "./scene-base.js";
import { EDGE_DASH } from "./shapes.js";
import { modelBounds } from "./model.js";

function labelScene(node, box) {
  const lines = wrapLabel(node.label, box.w, node.fontSize || 13);
  if (!lines.length) return null;
  const fs = node.fontSize || 13;
  const lh = fs * 1.28;
  const startY = box.y + box.h / 2 - ((lines.length - 1) * lh) / 2;
  return {
    tag: "text",
    attrs: {
      "font-family": FONT_STACK,
      "font-size": fs,
      "font-weight": 600,
      fill: node.textColor || "#101f68",
      "text-anchor": "middle",
      "pointer-events": "none"
    },
    children: lines.map((line, index) => ({
      tag: "tspan",
      attrs: { x: Math.round((box.x + box.w / 2) * 10) / 10, y: Math.round((startY + index * lh + fs * 0.35) * 10) / 10 },
      text: line
    }))
  };
}

export function nodeScene(node, options = {}) {
  const interactive = Boolean(options.interactive);
  const { elements, textBox } = shapeElements(node);
  const children = [];
  if (interactive) {
    children.push({
      tag: "rect",
      attrs: {
        x: node.x,
        y: node.y,
        width: node.w,
        height: node.h,
        fill: "transparent",
        class: "node-hit",
        "data-hit": "1",
        "data-node-id": node.id
      }
    });
  }
  children.push(...elements);
  const label = labelScene(node, textBox);
  if (label) children.push(label);
  return {
    tag: "g",
    attrs: { class: "node-group", "data-node-id": interactive ? node.id : undefined, "data-type": node.type },
    children
  };
}

export function edgeScene(edge, fromNode, toNode, options = {}) {
  const interactive = Boolean(options.interactive);
  if (!fromNode || !toNode) return null;
  const geometry = edgeGeometry(edge, fromNode, toNode);
  if (!geometry.d) return null;
  const color = edge.color || "#5f76a4";
  const width = edge.width || 1.8;
  const children = [];
  if (interactive) {
    children.push({
      tag: "path",
      attrs: {
        d: geometry.d,
        fill: "none",
        stroke: "transparent",
        "stroke-width": Math.max(18, width + 12),
        class: "edge-hit",
        "data-hit": "1",
        "data-edge-id": edge.id
      }
    });
  }
  const dash = EDGE_DASH[edge.style] || "";
  children.push({
    tag: "path",
    attrs: {
      d: geometry.d,
      fill: "none",
      stroke: color,
      "stroke-width": width,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      ...(dash ? { "stroke-dasharray": dash } : {})
    }
  });
  const arrowSize = 8 + width * 1.4;
  if (edge.arrowEnd && geometry.end) {
    children.push({ tag: "polygon", attrs: { points: arrowPolygon(geometry.end.x, geometry.end.y, geometry.endTravel, arrowSize), fill: color } });
  }
  if (edge.arrowStart && geometry.start) {
    children.push({
      tag: "polygon",
      attrs: { points: arrowPolygon(geometry.start.x, geometry.start.y, geometry.startTravel + Math.PI, arrowSize), fill: color }
    });
  }
  if (edge.label) {
    const mid = edgeMidpoint(edge, fromNode, toNode);
    const textWidth = Math.max(24, Math.min(260, edge.label.length * 6.4 + 12));
    children.push({
      tag: "rect",
      attrs: {
        x: Math.round((mid.x - textWidth / 2) * 10) / 10,
        y: Math.round((mid.y - 10) * 10) / 10,
        width: textWidth,
        height: 20,
        rx: 6,
        fill: "#ffffff",
        opacity: 0.9,
        "pointer-events": "none"
      }
    });
    children.push({
      tag: "text",
      attrs: {
        x: Math.round(mid.x * 10) / 10,
        y: Math.round((mid.y + 4) * 10) / 10,
        "font-family": FONT_STACK,
        "font-size": 11.5,
        "font-weight": 600,
        fill: color,
        "text-anchor": "middle",
        "pointer-events": "none"
      },
      text: edge.label
    });
  }
  return {
    tag: "g",
    attrs: { class: "edge-group", "data-edge-id": interactive ? edge.id : undefined },
    children
  };
}

export function buildScene(model, options = {}) {
  const interactive = Boolean(options.interactive);
  const background = options.background ?? "transparent";
  const padding = Number.isFinite(options.padding) ? options.padding : 72;
  const nodeMap = new Map(model.nodes.map((node) => [node.id, node]));
  const edgeChildren = [];
  for (const edge of model.edges) {
    const item = edgeScene(edge, nodeMap.get(edge.from), nodeMap.get(edge.to), { interactive });
    if (item) edgeChildren.push(item);
  }
  const nodeChildren = model.nodes.map((node) => nodeScene(node, { interactive }));
  let box = options.bounds || modelBounds(model, padding);
  if (!options.bounds && box && model.edges.some((edge) => edge.from === edge.to)) {
    box = { x: box.x - 40, y: box.y - 90, w: box.w + 120, h: box.h + 100 };
  }
  const width = box ? Math.max(1, Math.ceil(box.w)) : 640;
  const height = box ? Math.max(1, Math.ceil(box.h)) : 480;
  const viewBox = { x: box ? box.x : 0, y: box ? box.y : 0, w: width, h: height };
  const elements = [];
  if (background && background !== "transparent") {
    elements.push({ tag: "rect", attrs: { x: viewBox.x, y: viewBox.y, width, height, fill: background } });
  }
  elements.push({ tag: "g", attrs: { "font-family": FONT_STACK, class: "layer-edges" }, children: edgeChildren });
  elements.push({ tag: "g", attrs: { "font-family": FONT_STACK, class: "layer-nodes" }, children: nodeChildren });
  return { width, height, viewBox, elements };
}
