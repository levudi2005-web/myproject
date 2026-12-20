// Canvas interaction controller: d3-zoom (wheel/touch/programmatic), interactjs
// table dragging, marquee selection, column-to-column connect gestures, hover
// highlight and context menu events. Selection state itself lives in the store.

import { computeBounds, moveNodeElement, rerouteEdges, svgEl } from "./render.js";

const MIN_SCALE = 0.15;
const MAX_SCALE = 3;

export class CanvasController {
  constructor({ svg, callbacks = {} }) {
    this.svg = svg;
    this.callbacks = callbacks;
    this.result = null;
    this.transform = { x: 0, y: 0, k: 1 };
    this.spacePressed = false;
    this.dragState = null;
    this.marqueeState = null;
    this.connectState = null;
    this.hoverTableId = null;
    this.suppressClickUntil = 0;
    this.rafPending = false;
    this.bindings = [];
    this.setupZoom();
    this.bindEvents();
  }

  d3() {
    return globalThis.d3 || null;
  }

  viewport() {
    return this.svg.querySelector("[data-viewport]");
  }

  applyViewportTransform() {
    const viewport = this.viewport();
    if (viewport) {
      const { x, y, k } = this.transform;
      viewport.setAttribute("transform", `translate(${x}, ${y}) scale(${k})`);
    }
  }

  setupZoom() {
    const d3 = this.d3();
    if (d3 && typeof d3.zoom === "function") {
      this.zoomBehavior = d3
        .zoom()
        .scaleExtent([MIN_SCALE, MAX_SCALE])
        .filter((event) => {
          if (event.type === "wheel") return true;
          if (event.touches && event.touches.length) {
            return !(event.target && event.target.closest && event.target.closest(".node, .edge"));
          }
          if (event.button === 1) return true;
          if (event.button === 0 && (this.spacePressed || this.panMode)) return true;
          return false;
        })
        .on("zoom", (event) => {
          const { x, y, k } = event.transform;
          this.transform = { x, y, k };
          this.applyViewportTransform();
          this.callbacks.onZoom?.(this.transform);
        });
      this.d3Selection = d3.select(this.svg);
      this.d3Selection.call(this.zoomBehavior).on("dblclick.zoom", null);
    } else {
      this.svg.addEventListener(
        "wheel",
        (event) => {
          event.preventDefault();
          this.zoomBy(event.deltaY < 0 ? 1.12 : 0.9);
        },
        { passive: false }
      );
    }
  }

  applyTransform(next) {
    const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next.k));
    if (this.zoomBehavior && this.d3Selection) {
      const d3 = this.d3();
      this.d3Selection.call(this.zoomBehavior.transform, d3.zoomIdentity.translate(next.x, next.y).scale(k));
    } else {
      this.transform = { x: next.x, y: next.y, k };
      this.applyViewportTransform();
    }
  }

  zoomBy(factor) {
    const width = this.svg.clientWidth || 800;
    const height = this.svg.clientHeight || 600;
    const current = this.transform;
    const nextK = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.k * factor));
    const scaleDelta = nextK / current.k;
    const x = width / 2 - (width / 2 - current.x) * scaleDelta;
    const y = height / 2 - (height / 2 - current.y) * scaleDelta;
    this.applyTransform({ x, y, k: nextK });
  }

  fitToBounds(bounds, maxScale = 1.15) {
    const width = this.svg.clientWidth || 800;
    const height = this.svg.clientHeight || 600;
    const scale = Math.min(maxScale, Math.max(MIN_SCALE, Math.min(width / bounds.width, height / bounds.height)));
    const x = (width - bounds.width * scale) / 2 - bounds.x * scale;
    const y = (height - bounds.height * scale) / 2 - bounds.y * scale;
    this.applyTransform({ x, y, k: scale });
  }

  fitToContent() {
    if (!this.result) return;
    this.fitToBounds(computeBounds(this.result.nodeRects, 60), 1.15);
  }

  zoomToSelection(selection = {}) {
    if (!this.result) return;
    const rects = [];
    for (const node of this.result.viewModel.nodes) {
      const tableId = node.tableId;
      if (tableId && (selection.tableIds || []).includes(tableId)) {
        const rect = this.result.nodeRects.get(node.id);
        if (rect) rects.push(rect);
      }
    }
    if (selection.relationId) {
      for (const edge of this.result.viewModel.edges) {
        if (edge.relationId !== selection.relationId) continue;
        for (const nodeId of [edge.fromNode, edge.toNode]) {
          const rect = this.result.nodeRects.get(nodeId);
          if (rect) rects.push(rect);
        }
      }
    }
    if (!rects.length) {
      this.fitToContent();
      return;
    }
    const bounds = computeBounds(new Map(rects.map((rect, index) => [index, rect])), 80);
    this.fitToBounds(bounds, 1.4);
  }

  resetZoom() {
    this.applyTransform({ x: 0, y: 0, k: 1 });
  }

  screenToWorld(clientX, clientY) {
    const rect = this.svg.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.transform.x) / this.transform.k,
      y: (clientY - rect.top - this.transform.y) / this.transform.k
    };
  }

  setView(result) {
    this.result = result;
    this.applyViewportTransform();
    this.bindNodeDrag();
    this.bindConnectHandles();
  }

  bindConnectHandles() {
    if (!this.result) return;
    const handles = this.result.layers.nodes.querySelectorAll(".connect-handle");
    for (const handle of handles) {
      // Capture phase guarantees the connector drag starts before interact.js
      // can treat the pointer as a table drag.
      this.on(handle, "pointerdown", (event) => {
        if (event.button !== 0 || this.spacePressed || this.panMode) return;
        event.stopPropagation();
        this.startConnect(event, {
          type: "connect-handle",
          tableId: handle.getAttribute("data-connect-table"),
          columnId: handle.getAttribute("data-connect-column")
        });
      }, true);
    }
  }

  destroy() {
    for (const unbind of this.bindings) {
      try {
        unbind();
      } catch {
        /* ignore */
      }
    }
    this.bindings = [];
  }

  on(target, type, listener, options) {
    target.addEventListener(type, listener, options);
    this.bindings.push(() => target.removeEventListener(type, listener, options));
  }

  identifyTarget(target) {
    if (!target || typeof target.closest !== "function") return { type: "canvas" };
    const handle = target.closest(".connect-handle");
    if (handle) {
      return {
        type: "connect-handle",
        tableId: handle.getAttribute("data-connect-table"),
        columnId: handle.getAttribute("data-connect-column")
      };
    }
    const collapse = target.closest('[data-action="toggle-collapse"]');
    if (collapse) {
      const node = collapse.closest(".node");
      return { type: "collapse", tableId: node?.getAttribute("data-table-id") || null };
    }
    const row = target.closest(".column-row");
    if (row) {
      return {
        type: "column",
        tableId: row.getAttribute("data-table-id"),
        columnId: row.getAttribute("data-column-id"),
        nodeId: row.getAttribute("data-node-id")
      };
    }
    const nodeEl = target.closest(".node");
    if (nodeEl) {
      const nodeId = nodeEl.getAttribute("data-node-id");
      const node = this.result?.viewModel.nodes.find((item) => item.id === nodeId);
      return {
        type: "node",
        nodeId,
        tableId: nodeEl.getAttribute("data-table-id") || null,
        kind: nodeEl.getAttribute("data-kind"),
        relationId: node?.associationType === "relation" ? node.relationId : null
      };
    }
    const edge = target.closest(".edge");
    if (edge) {
      return {
        type: "edge",
        relationId: edge.getAttribute("data-relation-id") || null,
        edgeId: edge.getAttribute("data-edge-id")
      };
    }
    return { type: "canvas" };
  }

  bindEvents() {
    this.on(this.svg, "click", (event) => {
      const info = this.identifyTarget(event.target);
      if (info.type === "collapse" && info.tableId) {
        if (this.callbacks.onToggleCollapse) this.callbacks.onToggleCollapse(info.tableId);
      }
    });

    this.on(this.svg, "pointerdown", (event) => {
      if (event.button !== 0 || this.spacePressed || this.panMode) return;
      const info = this.identifyTarget(event.target);
      if (info.type === "connect-handle") {
        this.startConnect(event, info);
        return;
      }
      if (info.type === "collapse") return;
      const multi = event.ctrlKey || event.metaKey || event.shiftKey;
      if (info.type === "column") {
        this.callbacks.onSelect?.({ type: "column", tableId: info.tableId, columnId: info.columnId, multi });
        return;
      }
      if (info.type === "node") {
        if (info.tableId) this.callbacks.onSelect?.({ type: "table", tableId: info.tableId, multi });
        else if (info.relationId) this.callbacks.onSelect?.({ type: "relation", relationId: info.relationId, multi });
        return;
      }
      if (info.type === "edge" && info.relationId) {
        this.callbacks.onSelect?.({ type: "relation", relationId: info.relationId, multi });
        return;
      }
      if (info.type === "canvas") this.startMarquee(event);
    });

    let hoverFrame = 0;
    this.on(this.svg, "pointermove", (event) => {
      if (this.dragState || this.connectState || this.marqueeState) return;
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        const info = this.identifyTarget(event.target);
        const tableId = info.tableId || null;
        if (tableId !== this.hoverTableId) {
          this.hoverTableId = tableId;
          this.callbacks.onHover?.(tableId);
        }
      });
    });
    this.on(this.svg, "pointerleave", () => {
      if (this.hoverTableId !== null) {
        this.hoverTableId = null;
        this.callbacks.onHover?.(null);
      }
    });

    this.on(this.svg, "contextmenu", (event) => {
      event.preventDefault();
      const info = this.identifyTarget(event.target);
      this.callbacks.onContextMenu?.({ clientX: event.clientX, clientY: event.clientY, target: info });
    });

    this.on(window, "keydown", (event) => {
      if (event.code !== "Space") return;
      const target = event.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
      if (["input", "textarea", "select", "button"].includes(tag) || (target && target.isContentEditable)) return;
      this.spacePressed = true;
      this.svg.classList.add("is-panning");
      event.preventDefault();
    });
    this.on(window, "keyup", (event) => {
      if (event.code !== "Space") return;
      this.spacePressed = false;
      this.svg.classList.remove("is-panning");
    });
    this.on(window, "blur", () => {
      this.spacePressed = false;
      this.svg.classList.remove("is-panning");
    });
  }

  bindNodeDrag() {
    const interactLib = globalThis.interact;
    if (typeof interactLib !== "function" || !this.result) return;
    const elements = this.result.layers.nodes.querySelectorAll(".node");
    for (const element of elements) {
      const nodeId = element.getAttribute("data-node-id");
      const node = this.result.viewModel.nodes.find((item) => item.id === nodeId);
      if (!node) continue;
      interactLib(element).draggable({
        inertia: false,
        autoScroll: false,
        ignoreFrom: ".connect-handle, .node-collapse",
        listeners: {
          start: (event) => this.handleDragStart(event, node),
          move: (event) => this.handleDragMove(event),
          end: (event) => this.handleDragEnd(event)
        }
      });
    }
  }

  nodeForTable(tableId) {
    if (!this.result) return null;
    const node = this.result.viewModel.nodes.find(
      (item) =>
        item.tableId === tableId &&
        (item.kind === "table" || item.kind === "entity" || (item.kind === "association" && item.associationType === "junction"))
    );
    if (!node) return null;
    const rect = this.result.nodeRects.get(node.id);
    return rect ? { nodeId: node.id, rect } : null;
  }

  handleDragStart(event, node) {
    if (this.spacePressed || !this.result) {
      event.interaction.stop();
      return;
    }
    const selection = this.callbacks.getSelection ? this.callbacks.getSelection() : { tableIds: [] };
    let entries = [];
    if (node.tableId) {
      let tableIds =
        selection.tableIds && selection.tableIds.includes(node.tableId) ? selection.tableIds.slice() : [node.tableId];
      tableIds = tableIds.filter((id) => this.nodeForTable(id));
      if (!tableIds.includes(node.tableId)) tableIds.push(node.tableId);
      entries = tableIds
        .map((tableId) => {
          const found = this.nodeForTable(tableId);
          return found
            ? { tableId, key: tableId, nodeId: found.nodeId, startX: found.rect.x, startY: found.rect.y }
            : null;
        })
        .filter(Boolean);
    } else {
      // Relation association diamonds (assoc_r_*) have no backing table; key
      // their position by node id so they stay independently draggable.
      const rect = this.result.nodeRects.get(node.id);
      if (rect) {
        entries = [{ tableId: null, key: node.id, nodeId: node.id, startX: rect.x, startY: rect.y }];
      }
    }
    if (!entries.length) {
      event.interaction.stop();
      return;
    }
    this.suppressClickUntil = Date.now() + 250;
    this.dragState = { entries, dx: 0, dy: 0, frame: 0 };
    const positions = {};
    for (const entry of entries) positions[entry.key] = { x: entry.startX, y: entry.startY };
    this.callbacks.onDragStart?.({
      tableIds: entries.map((entry) => entry.tableId).filter(Boolean),
      nodeIds: entries.map((entry) => entry.nodeId),
      positions
    });
  }

  handleDragMove(event) {
    if (!this.dragState) return;
    this.dragState.dx += event.dx || 0;
    this.dragState.dy += event.dy || 0;
    if (this.dragState.frame) return;
    this.dragState.frame = requestAnimationFrame(() => {
      if (!this.dragState) return;
      this.dragState.frame = 0;
      this.applyDrag();
    });
  }

  applyDrag() {
    const state = this.dragState;
    if (!state || !this.result) return;
    const k = this.transform.k || 1;
    const dx = state.dx / k;
    const dy = state.dy / k;
    const movedNodeIds = new Set();
    const positions = {};
    for (const entry of state.entries) {
      const x = Math.round(entry.startX + dx);
      const y = Math.round(entry.startY + dy);
      moveNodeElement(this.result, entry.nodeId, x, y);
      movedNodeIds.add(entry.nodeId);
      positions[entry.key] = { x, y };
    }
    rerouteEdges(this.result, movedNodeIds);
    this.callbacks.onDragMove?.({
      tableIds: state.entries.map((entry) => entry.tableId).filter(Boolean),
      nodeIds: state.entries.map((entry) => entry.nodeId),
      positions
    });
  }

  handleDragEnd() {
    if (!this.dragState) return;
    if (this.dragState.frame) {
      cancelAnimationFrame(this.dragState.frame);
      this.dragState.frame = 0;
    }
    this.applyDrag();
    const state = this.dragState;
    this.dragState = null;
    const k = this.transform.k || 1;
    const dx = state.dx / k;
    const dy = state.dy / k;
    const positions = {};
    for (const entry of state.entries) {
      positions[entry.key] = { x: Math.round(entry.startX + dx), y: Math.round(entry.startY + dy) };
    }
    this.callbacks.onDragEnd?.({
      tableIds: state.entries.map((entry) => entry.tableId).filter(Boolean),
      nodeIds: state.entries.map((entry) => entry.nodeId),
      positions
    });
  }

  startMarquee(event) {
    if (!this.result) return;
    const overlay = this.result.layers.overlay;
    if (!overlay) return;
    const startWorld = this.screenToWorld(event.clientX, event.clientY);
    const startClient = { x: event.clientX, y: event.clientY };
    const rectEl = svgEl("rect", {
      class: "marquee",
      x: startWorld.x,
      y: startWorld.y,
      width: 0,
      height: 0,
      rx: 4
    });
    overlay.appendChild(rectEl);
    this.marqueeState = { startWorld, startClient, rectEl, moved: false };

    const move = (moveEvent) => {
      if (!this.marqueeState) return;
      const world = this.screenToWorld(moveEvent.clientX, moveEvent.clientY);
      const start = this.marqueeState.startWorld;
      this.marqueeState.rectEl.setAttribute("x", Math.min(start.x, world.x));
      this.marqueeState.rectEl.setAttribute("y", Math.min(start.y, world.y));
      this.marqueeState.rectEl.setAttribute("width", Math.abs(world.x - start.x));
      this.marqueeState.rectEl.setAttribute("height", Math.abs(world.y - start.y));
      if (Math.abs(moveEvent.clientX - startClient.x) > 4 || Math.abs(moveEvent.clientY - startClient.y) > 4) {
        this.marqueeState.moved = true;
      }
    };
    const up = (upEvent) => {
      if (!this.marqueeState) return;
      const state = this.marqueeState;
      this.marqueeState = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      state.rectEl.remove();
      if (!state.moved) {
        this.callbacks.onSelect?.({ type: "canvas" });
        return;
      }
      const end = this.screenToWorld(upEvent.clientX, upEvent.clientY);
      const box = {
        x: Math.min(state.startWorld.x, end.x),
        y: Math.min(state.startWorld.y, end.y),
        width: Math.abs(end.x - state.startWorld.x),
        height: Math.abs(end.y - state.startWorld.y)
      };
      const tableIds = [];
      for (const node of this.result.viewModel.nodes) {
        if (!node.tableId) continue;
        const rect = this.result.nodeRects.get(node.id);
        if (!rect) continue;
        if (rect.x < box.x + box.width && rect.x + rect.width > box.x && rect.y < box.y + box.height && rect.y + rect.height > box.y) {
          if (!tableIds.includes(node.tableId)) tableIds.push(node.tableId);
        }
      }
      this.callbacks.onSelect?.({ type: "marquee", tableIds });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  startConnect(event, info) {
    if (!this.result) return;
    event.stopPropagation();
    event.preventDefault();
    const overlay = this.result.layers.overlay;
    if (!overlay) return;
    const rect = event.target.getBoundingClientRect();
    const fromPoint = this.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const selectedColumns = this.callbacks.getSelectedColumns ? this.callbacks.getSelectedColumns() : [];
    let fromColumns = [info.columnId];
    if (
      selectedColumns.length > 1 &&
      selectedColumns.every((item) => item.tableId === info.tableId) &&
      selectedColumns.some((item) => item.columnId === info.columnId)
    ) {
      fromColumns = selectedColumns.map((item) => item.columnId);
    }
    const preview = svgEl("path", {
      class: "connect-preview",
      d: `M ${fromPoint.x} ${fromPoint.y} L ${fromPoint.x} ${fromPoint.y}`
    });
    overlay.appendChild(preview);
    this.connectState = { fromTableId: info.tableId, fromColumns, fromPoint, preview };
    this.svg.classList.add("is-connecting");

    const clearDropHighlight = () => {
      for (const element of this.svg.querySelectorAll(".is-drop-target")) element.classList.remove("is-drop-target");
    };
    const move = (moveEvent) => {
      if (!this.connectState) return;
      const world = this.screenToWorld(moveEvent.clientX, moveEvent.clientY);
      this.connectState.preview.setAttribute(
        "d",
        `M ${fromPoint.x} ${fromPoint.y} L ${world.x} ${world.y}`
      );
      clearDropHighlight();
      const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const node = under && under.closest ? under.closest(".node") : null;
      if (node && node.getAttribute("data-table-id")) node.classList.add("is-drop-target");
    };
    const up = (upEvent) => {
      if (!this.connectState) return;
      const state = this.connectState;
      this.connectState = null;
      this.svg.classList.remove("is-connecting");
      state.preview.remove();
      clearDropHighlight();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const under = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
      const targetInfo = under ? this.identifyTarget(under) : { type: "canvas" };
      const toTableId = targetInfo.tableId || null;
      if (!toTableId || (targetInfo.type !== "column" && targetInfo.type !== "node")) return;
      this.callbacks.onConnect?.({
        fromTableId: state.fromTableId,
        fromColumns: state.fromColumns,
        toTableId,
        toColumnId: targetInfo.type === "column" ? targetInfo.columnId : null,
        clientX: upEvent.clientX,
        clientY: upEvent.clientY
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
}
