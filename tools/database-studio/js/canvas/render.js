// SVG renderer for the diagram canvas. All user data is written with
// createElementNS/textContent (never innerHTML) to avoid XSS.

import { routeEdgeGeometry, roundedPath, labelPosition, endpointMarker } from "./connectors.js";

export const SVG_NS = "http://www.w3.org/2000/svg";

export function svgEl(tag, attrs = {}, text = null) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue;
    element.setAttribute(key, String(value));
  }
  if (text !== null && text !== undefined) element.textContent = String(text);
  return element;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function truncate(text, maxChars) {
  const value = String(text ?? "");
  if (maxChars <= 1) return "";
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1))}…`;
}

const BADGE_ORDER = [
  ["pk", "PK"],
  ["fk", "FK"],
  ["uq", "UQ"],
  ["ai", "AI"],
  ["nn", "NN"]
];

function badgesFor(column) {
  const labels = column.labels || {};
  const out = [];
  for (const [key, label] of BADGE_ORDER) {
    if (labels[key]) out.push({ key, label });
  }
  return out;
}

function badgePrefix(column) {
  return badgesFor(column).map((badge) => badge.label).join(" ");
}

export function measureNode(node, view = "erd") {
  if (node.kind === "association") {
    const attrs = node.columns || [];
    let width = Math.max(150, String(node.name || "").length * 8 + 56);
    for (const column of attrs) {
      width = Math.max(width, 36 + String(column.name || "").length * 7.2 + badgePrefix(column).length * 6 + 28);
    }
    width = clamp(width, 150, 340);
    const height = 64 + attrs.length * 20 + (attrs.length ? 8 : 0);
    return { width: Math.round(width), height, headerHeight: 64, rowHeight: 20, isDiamond: true };
  }
  const columns = node.collapsed ? [] : node.columns || [];
  let width = Math.max(190, String(node.displayName || node.name || "").length * 8 + 54);
  for (const column of columns) {
    const prefix = badgePrefix(column);
    const typeText = view === "mld" || view === "mcd" || view === "chen" ? "" : column.typeText || "";
    const defaultText = column.defaultValue ? `= ${column.defaultValue}` : "";
    const rowWidth =
      22 +
      prefix.length * 6.2 +
      (prefix ? 6 : 0) +
      String(column.name || "").length * 7.2 +
      (typeText ? 14 + typeText.length * 6.4 : 0) +
      (defaultText ? 10 + defaultText.length * 6 : 0) +
      18;
    width = Math.max(width, rowWidth);
  }
  width = clamp(width, 190, 400);
  const footer = view === "mpd" && (node.indexCount > 0 || node.checkCount > 0) ? 20 : 0;
  const height = 32 + columns.length * 22 + 8 + (node.collapsed ? 6 : 0) + footer;
  return { width: Math.round(width), height, headerHeight: 32, rowHeight: 22, footer, isDiamond: false };
}

function addTitle(element, lines) {
  const title = svgEl("title", {}, lines.filter(Boolean).join("\n"));
  element.appendChild(title);
}

function badgeRow(parent, column, x, y) {
  let cursor = x;
  for (const badge of badgesFor(column)) {
    const tspan = svgEl("tspan", { class: `badge badge-${badge.key}`, x: cursor, y }, badge.label);
    parent.appendChild(tspan);
    cursor += badge.label.length * 6.2 + 4;
  }
  return cursor;
}

function columnRow(node, rect, column, index, ctx, options = {}) {
  const rowHeight = options.rowHeight || 22;
  const top = options.top ?? 32;
  const showTypes = options.showTypes !== false;
  const selected = ctx.selectionSets.columns.has(`${node.tableId}:${column.id}`);
  const row = svgEl("g", {
    class: `column-row${selected ? " is-selected" : ""}`,
    transform: `translate(0, ${top + index * rowHeight})`,
    "data-table-id": node.tableId,
    "data-column-id": column.id,
    "data-node-id": node.id
  });
  row.appendChild(svgEl("rect", { class: "col-bg", x: 0, y: 0, width: rect.width, height: rowHeight }));

  const badgeText = svgEl("text", { class: "col-badges", x: 10, y: Math.round(rowHeight - 7) });
  const badgeEnd = badgeRow(badgeText, column, 10, Math.round(rowHeight - 7));
  if (badgeText.childNodes.length) row.appendChild(badgeText);
  const nameX = badgeText.childNodes.length ? badgeEnd + 2 : 10;

  const displayName = column.defaultValue ? `${column.name} = ${column.defaultValue}` : column.name;
  const typeText = showTypes ? column.typeText || "" : "";
  const typeWidth = typeText ? Math.min(typeText.length, 18) * 6.4 + 12 : 0;
  const nameChars = Math.max(4, Math.floor((rect.width - nameX - typeWidth - 14) / 7.2));
  const nameEl = svgEl(
    "text",
    { class: "col-name", x: nameX, y: Math.round(rowHeight - 7) },
    truncate(displayName, nameChars)
  );
  row.appendChild(nameEl);
  if (typeText) {
    row.appendChild(
      svgEl(
        "text",
        {
          class: "col-type",
          x: rect.width - 10,
          y: Math.round(rowHeight - 7),
          "text-anchor": "end"
        },
        truncate(typeText, 18)
      )
    );
  }
  if (options.connectable) {
    row.appendChild(
      svgEl("circle", {
        class: "connect-handle",
        cx: rect.width - 4,
        cy: rowHeight / 2,
        r: 5,
        "data-connect-table": node.tableId,
        "data-connect-column": column.id
      })
    );
  }
  const flags = badgesFor(column)
    .map((badge) => badge.label)
    .join(" ");
  addTitle(row, [
    `${column.name}${column.typeText ? ` ${column.typeText}` : ""}`,
    flags ? `[${flags}]` : "",
    column.defaultValue ? `DEFAULT ${column.defaultValue}` : "",
    column.note ? `Note: ${column.note}` : ""
  ]);
  return row;
}

function nodeClassList(node, ctx) {
  const classes = ["node", `node-${node.kind}`];
  if (node.shape === "diamond") classes.push("node-diamond");
  if (node.shape === "rectangle") classes.push("node-rectangle");
  if (node.collapsed) classes.push("is-collapsed");
  if (node.external) classes.push("is-external");
  if (node.tableId && ctx.selectionSets.tables.has(node.tableId)) classes.push("is-selected");
  if (ctx.highlight) {
    if (node.tableId && ctx.highlight.tableIds.has(node.tableId)) classes.push("is-highlighted");
    else if (ctx.highlight.tableIds.size) classes.push("is-dimmed");
  }
  return classes.join(" ");
}

function safeColor(color) {
  const value = String(color || "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
  if (/^[a-zA-Z]+$/.test(value)) return value;
  return "";
}

export function renderNodeElement(node, rect, ctx) {
  const group = svgEl("g", {
    class: nodeClassList(node, ctx),
    "data-node-id": node.id,
    "data-table-id": node.tableId || "",
    "data-kind": node.kind,
    transform: `translate(${rect.x}, ${rect.y})`
  });
  const headerHeight = 32;

  if (node.shape === "diamond") {
    const points =
      node.kind === "association"
        ? `0,32 ${Math.round(rect.width / 2)},0 ${rect.width},32 ${Math.round(rect.width / 2)},64`
        : `0,32 ${Math.round(rect.width / 2)},0 ${rect.width},32 ${Math.round(rect.width / 2)},64`;
    group.appendChild(svgEl("polygon", { class: "node-frame assoc-diamond", points }));
    const color = safeColor(node.color);
    if (color && node.kind === "association") group.firstChild.style.fill = color;
    group.appendChild(
      svgEl(
        "text",
        { class: "assoc-name", x: Math.round(rect.width / 2), y: 36, "text-anchor": "middle" },
        truncate(node.displayName || node.name, Math.floor((rect.width - 26) / 8))
      )
    );
    (node.columns || []).forEach((column, index) => {
      group.appendChild(
        columnRow(node, rect, column, index, ctx, { top: 64, rowHeight: 20, showTypes: false, connectable: false })
      );
    });
    addTitle(group, [node.displayName || node.name, node.note ? `Note: ${node.note}` : ""]);
    return group;
  }

  group.appendChild(svgEl("rect", { class: "node-frame", x: 0, y: 0, width: rect.width, height: rect.height, rx: 12 }));
  const headerPath = `M 12 0 H ${rect.width - 12} A 12 12 0 0 1 ${rect.width} 12 V ${headerHeight} H 0 V 12 A 12 12 0 0 1 12 0 Z`;
  const header = svgEl("path", { class: "node-header", d: headerPath });
  const color = safeColor(node.color);
  if (color) header.style.fill = color;
  group.appendChild(header);
  group.appendChild(
    svgEl(
      "text",
      { class: "node-title", x: 12, y: 21 },
      truncate(node.displayName || node.name, Math.floor((rect.width - 54) / 8))
    )
  );

  const collapse = svgEl("g", {
    class: "node-collapse",
    "data-action": "toggle-collapse",
    transform: `translate(${rect.width - 20}, 16)`
  });
  collapse.appendChild(svgEl("circle", { class: "collapse-btn", cx: 0, cy: 0, r: 8.5 }));
  collapse.appendChild(svgEl("text", { class: "collapse-icon", x: 0, y: 4, "text-anchor": "middle" }, node.collapsed ? "▸" : "▾"));
  addTitle(collapse, [ctx.t ? ctx.t(node.collapsed ? "canvas.expandTable" : "canvas.collapseTable") : "Collapse / expand"]);
  group.appendChild(collapse);

  if (node.collapsed) {
    group.appendChild(
      svgEl(
        "text",
        { class: "col-name collapsed-summary", x: 12, y: 47 },
        ctx.t ? ctx.t("canvas.collapsedSummary", { count: (node.columns || []).length }) : `${(node.columns || []).length} columns`
      )
    );
  } else {
    (node.columns || []).forEach((column, index) => {
      group.appendChild(
        columnRow(node, rect, column, index, ctx, { top: 32, rowHeight: 22, showTypes: true, connectable: ctx.connectable !== false })
      );
    });
  }

  const footer = ctx.view === "mpd" && (node.indexCount > 0 || node.checkCount > 0);
  if (footer) {
    const parts = [];
    if (node.indexCount > 0) parts.push(`Indexes: ${node.indexCount}`);
    if (node.checkCount > 0) parts.push(`Checks: ${node.checkCount}`);
    group.appendChild(svgEl("text", { class: "node-footer", x: 10, y: rect.height - 7 }, parts.join(" · ")));
  }
  addTitle(group, [
    node.displayName || node.name,
    node.note ? `Note: ${node.note}` : "",
    node.external ? "External table" : ""
  ]);
  return group;
}

function anchorOffset(anchor, along, across) {
  return {
    x: anchor.x + anchor.dir.x * along + -anchor.dir.y * across,
    y: anchor.y + anchor.dir.y * along + anchor.dir.x * across
  };
}

export function populateEdgeGroup(group, edge, geometry, ctx) {
  while (group.firstChild) group.removeChild(group.firstChild);
  const d = roundedPath(geometry.points, 12);
  group.appendChild(svgEl("path", { class: "edge-hit", d }));
  group.appendChild(svgEl("path", { class: "edge-line", d }));

  if (edge.kind === "fk" && ctx.notation !== "1n") {
    const fromKind = edge.fromCard === "N" ? "many" : "one";
    const markers = [
      { anchor: geometry.fromAnchor, kind: fromKind, nullable: Boolean(edge.nullable) },
      { anchor: geometry.toAnchor, kind: "one", nullable: false }
    ];
    for (const item of markers) {
      const marker = endpointMarker(item.anchor, item.kind, item.nullable);
      const markerPath = marker.segments.map(([a, b]) => `M ${a.x} ${a.y} L ${b.x} ${b.y}`).join(" ");
      group.appendChild(svgEl("path", { class: "edge-marker", d: markerPath }));
      if (marker.circle) {
        group.appendChild(
          svgEl("circle", { class: "edge-marker-circle", cx: marker.circle.x, cy: marker.circle.y, r: marker.circle.r })
        );
      }
    }
  } else if (edge.kind === "fk") {
    const fromPos = anchorOffset(geometry.fromAnchor, 15, -11);
    const toPos = anchorOffset(geometry.toAnchor, 15, -11);
    group.appendChild(svgEl("text", { class: "edge-card-label", x: fromPos.x, y: fromPos.y, "text-anchor": "middle" }, edge.fromCard));
    group.appendChild(svgEl("text", { class: "edge-card-label", x: toPos.x, y: toPos.y, "text-anchor": "middle" }, edge.toCard));
  } else {
    const pos = anchorOffset(geometry.toAnchor, 16, -12);
    group.appendChild(svgEl("text", { class: "edge-card-label", x: pos.x, y: pos.y, "text-anchor": "middle" }, edge.card));
  }

  const titleLines = [];
  if (edge.constraintName) titleLines.push(edge.constraintName);
  if (edge.kind === "fk") {
    titleLines.push(edge.label || "");
    if (edge.onDelete) titleLines.push(`ON DELETE ${edge.onDelete}`);
    if (edge.onUpdate) titleLines.push(`ON UPDATE ${edge.onUpdate}`);
    if (edge.nullable) titleLines.push("Nullable FK");
  } else {
    titleLines.push(`${edge.cardinality || edge.card}${edge.columnLabel ? ` · ${edge.columnLabel}` : ""}`);
  }
  group.appendChild(svgEl("title", {}, titleLines.filter(Boolean).join("\n")));
}

function ensureViewport(svg) {
  for (const child of Array.from(svg.children)) {
    if (child.getAttribute && child.getAttribute("data-viewport") !== null) return child;
  }
  const viewport = svgEl("g", { class: "viewport", "data-viewport": "" });
  svg.appendChild(viewport);
  return viewport;
}

function resolvePositions(viewModel, positions = {}) {
  const sizes = new Map();
  for (const node of viewModel.nodes) sizes.set(node.id, measureNode(node, viewModel.view));
  const resolved = new Map();
  for (const node of viewModel.nodes) {
    const own = positions[node.id] || (node.tableId ? positions[node.tableId] : null);
    if (own && Number.isFinite(Number(own.x)) && Number.isFinite(Number(own.y))) {
      resolved.set(node.id, { x: Number(own.x), y: Number(own.y) });
    }
  }
  let fallbackIndex = 0;
  for (const node of viewModel.nodes) {
    if (resolved.has(node.id)) continue;
    const size = sizes.get(node.id);
    if (node.anchorFromTable && node.anchorToTable) {
      const fromPos = positions[node.anchorFromTable];
      const toPos = positions[node.anchorToTable];
      if (fromPos && toPos) {
        if (node.anchorFromTable === node.anchorToTable) {
          resolved.set(node.id, { x: fromPos.x + 420 + (fallbackIndex % 3) * 80, y: fromPos.y + 40 + (fallbackIndex % 4) * 60 });
        } else {
          resolved.set(node.id, {
            x: Math.round((fromPos.x + toPos.x) / 2),
            y: Math.round((fromPos.y + toPos.y) / 2 + 30)
          });
        }
        fallbackIndex += 1;
        continue;
      }
    }
    resolved.set(node.id, { x: 80 + (fallbackIndex % 5) * 330, y: 80 + Math.floor(fallbackIndex / 5) * 260 });
    fallbackIndex += 1;
  }
  const rects = new Map();
  for (const node of viewModel.nodes) {
    const size = sizes.get(node.id);
    const pos = resolved.get(node.id);
    rects.set(node.id, { x: pos.x, y: pos.y, width: size.width, height: size.height });
  }
  return rects;
}

function buildContext(viewModel, options, selectionSets, highlight) {
  return {
    view: viewModel.view,
    notation: options.notation || viewModel.notation,
    selectionSets,
    highlight,
    t: options.t,
    connectable: !viewModel.conceptual && options.connectable !== false
  };
}

function normalizeSelection(selection = {}) {
  return {
    tables: new Set(selection.tableIds || []),
    columns: new Set(selection.columns || []),
    relationId: selection.relationId || null
  };
}

export function renderDiagram(svg, viewModel, options = {}) {
  const viewport = ensureViewport(svg);
  for (const selector of ["[data-layer='edges']", "[data-layer='nodes']", "[data-layer='overlay']"]) {
    const existing = viewport.querySelector(selector);
    if (existing) existing.remove();
  }
  const edgeLayer = svgEl("g", { class: "layer-edges", "data-layer": "edges" });
  const nodeLayer = svgEl("g", { class: "layer-nodes", "data-layer": "nodes" });
  const overlayLayer = svgEl("g", { class: "layer-overlay", "data-layer": "overlay" });
  viewport.appendChild(edgeLayer);
  viewport.appendChild(nodeLayer);
  viewport.appendChild(overlayLayer);

  const selectionSets = normalizeSelection(options.selection);
  const highlight = options.highlight || null;
  const ctx = buildContext(viewModel, options, selectionSets, highlight);
  const nodeRects = resolvePositions(viewModel, options.positions || {});
  const obstacles = Array.from(nodeRects.values());
  const edgeGeometries = new Map();

  const orderedEdges = viewModel.edges.slice().sort((a, b) => {
    const aSelected = selectionSets.relationId && a.relationId === selectionSets.relationId ? 1 : 0;
    const bSelected = selectionSets.relationId && b.relationId === selectionSets.relationId ? 1 : 0;
    return aSelected - bSelected;
  });

  for (const edge of orderedEdges) {
    const fromRect = nodeRects.get(edge.fromNode);
    const toRect = nodeRects.get(edge.toNode);
    const geometry = routeEdgeGeometry(fromRect, toRect, obstacles);
    if (!geometry) continue;
    edgeGeometries.set(edge.id, geometry);
    const classes = ["edge", `edge-${edge.kind}`];
    if (selectionSets.relationId && edge.relationId === selectionSets.relationId) classes.push("is-selected");
    if (highlight) {
      if (edge.relationId && highlight.relationIds.has(edge.relationId)) classes.push("is-highlighted");
      else if (highlight.tableIds.size) classes.push("is-dimmed");
    }
    const group = svgEl("g", {
      class: classes.join(" "),
      "data-edge-id": edge.id,
      "data-relation-id": edge.relationId || ""
    });
    populateEdgeGroup(group, edge, geometry, ctx);
    edgeLayer.appendChild(group);
  }

  for (const node of viewModel.nodes) {
    const rect = nodeRects.get(node.id);
    const element = renderNodeElement(node, rect, ctx);
    nodeLayer.appendChild(element);
  }

  return {
    svg,
    viewport,
    layers: { edges: edgeLayer, nodes: nodeLayer, overlay: overlayLayer },
    nodeRects,
    edgeGeometries,
    viewModel,
    options,
    selectionSets,
    highlight,
    ctx
  };
}

// Updates only the edges attached to moved nodes during a drag gesture.
export function rerouteEdges(result, movedNodeIds) {
  if (!result) return;
  const moved = movedNodeIds instanceof Set ? movedNodeIds : new Set(movedNodeIds);
  const obstacles = Array.from(result.nodeRects.values());
  for (const edge of result.viewModel.edges) {
    if (!moved.has(edge.fromNode) && !moved.has(edge.toNode)) continue;
    const fromRect = result.nodeRects.get(edge.fromNode);
    const toRect = result.nodeRects.get(edge.toNode);
    const geometry = routeEdgeGeometry(fromRect, toRect, obstacles);
    if (!geometry) continue;
    result.edgeGeometries.set(edge.id, geometry);
    const selector = `[data-edge-id="${edge.id}"]`;
    const group = result.layers.edges.querySelector(selector);
    if (group) populateEdgeGroup(group, edge, geometry, result.ctx);
  }
}

export function moveNodeElement(result, nodeId, x, y) {
  if (!result) return;
  const rect = result.nodeRects.get(nodeId);
  if (rect) {
    rect.x = x;
    rect.y = y;
  }
  const group = result.layers.nodes.querySelector(`[data-node-id="${nodeId}"]`);
  if (group) group.setAttribute("transform", `translate(${x}, ${y})`);
}

export function applyHighlight(svg, highlight) {
  const nodes = svg.querySelectorAll(".node");
  for (const node of nodes) {
    const tableId = node.getAttribute("data-table-id");
    node.classList.remove("is-highlighted", "is-dimmed");
    if (!highlight) continue;
    if (tableId && highlight.tableIds.has(tableId)) node.classList.add("is-highlighted");
    else if (highlight.tableIds.size) node.classList.add("is-dimmed");
  }
  const edges = svg.querySelectorAll(".edge");
  for (const edge of edges) {
    const relationId = edge.getAttribute("data-relation-id");
    edge.classList.remove("is-highlighted", "is-dimmed");
    if (!highlight) continue;
    if (relationId && highlight.relationIds.has(relationId)) edge.classList.add("is-highlighted");
    else if (highlight.tableIds.size) edge.classList.add("is-dimmed");
  }
}

export function computeBounds(nodeRects, padding = 40) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of nodeRects.values()) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 800, height: 600 };
  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2
  };
}
