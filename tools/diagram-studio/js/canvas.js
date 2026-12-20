// Canvas controller: renders the interactive scene, selection overlay, grid and minimap.
// Pointer/keyboard interaction lives in canvas-input.js.

import { buildScene } from "./scene.js";
import { sceneNodeToDom } from "./render.js";
import { modelBounds, selectionBounds, edgeGeometryFor, getNode, getEdge } from "./model.js";
import { edgeMidpoint } from "./geometry.js";
import { createView, screenToWorld, worldToScreen, fitBox, zoomAtView, visibleWorldRect, MIN_SCALE, MAX_SCALE } from "./viewport.js";
import { clear } from "../../_shared/js/ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export const RESIZE_HANDLES = [
  { id: "nw", fx: 0, fy: 0, cursor: "nwse-resize" },
  { id: "n", fx: 0.5, fy: 0, cursor: "ns-resize" },
  { id: "ne", fx: 1, fy: 0, cursor: "nesw-resize" },
  { id: "e", fx: 1, fy: 0.5, cursor: "ew-resize" },
  { id: "se", fx: 1, fy: 1, cursor: "nwse-resize" },
  { id: "s", fx: 0.5, fy: 1, cursor: "ns-resize" },
  { id: "sw", fx: 0, fy: 1, cursor: "nesw-resize" },
  { id: "w", fx: 0, fy: 0.5, cursor: "ew-resize" }
];

export const CONNECT_SIDES = [
  { id: "top", fx: 0.5, fy: 0 },
  { id: "right", fx: 1, fy: 0.5 },
  { id: "bottom", fx: 0.5, fy: 1 },
  { id: "left", fx: 0, fy: 0.5 }
];

export class CanvasController {
  constructor({ svg, area, store }) {
    this.svg = svg;
    this.area = area;
    this.store = store;
    this.view = createView();
    this.listeners = new Map();
    this.minimapSvg = document.getElementById("minimap-svg");
    this.minimapIndicator = null;
    this.editor = null;
    this.raf = 0;
    this.lastBounds = null;
    this.build();
    this.store.on("model", () => this.requestRender());
    this.store.on("selection", () => this.requestRender());
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload = null) {
    for (const handler of [...(this.listeners.get(event) || [])]) {
      try {
        handler(payload);
      } catch {
        /* view listeners must not break the canvas */
      }
    }
  }

  createScreenNode(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    this.screenLayer.appendChild(node);
    return node;
  }

  build() {
    clear(this.svg);
    const viewport = document.createElementNS(SVG_NS, "g");
    viewport.setAttribute("class", "viewport");
    const sceneLayer = document.createElementNS(SVG_NS, "g");
    sceneLayer.setAttribute("class", "layer-scene");
    const overlayLayer = document.createElementNS(SVG_NS, "g");
    overlayLayer.setAttribute("class", "layer-overlay");
    viewport.appendChild(sceneLayer);
    viewport.appendChild(overlayLayer);
    const screenLayer = document.createElementNS(SVG_NS, "g");
    screenLayer.setAttribute("class", "screen-layer");
    this.svg.appendChild(viewport);
    this.svg.appendChild(screenLayer);
    this.viewportEl = viewport;
    this.sceneLayer = sceneLayer;
    this.overlayLayer = overlayLayer;
    this.screenLayer = screenLayer;
    this.previewEl = this.createScreenNode("path", { class: "connect-preview", d: "" });
    this.previewEl.style.display = "none";
    this.marqueeEl = this.createScreenNode("rect", { class: "marquee", x: 0, y: 0, width: 0, height: 0 });
    this.marqueeEl.style.display = "none";
  }

  requestRender() {
    if (this.raf) return;
    this.raf = window.requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  render() {
    this.renderScene();
    this.renderOverlay();
    this.applyView();
  }

  renderScene() {
    const scene = buildScene(this.store.model, { interactive: true, background: "transparent" });
    clear(this.sceneLayer);
    for (const node of scene.elements || []) {
      const dom = sceneNodeToDom(node, document);
      if (dom) this.sceneLayer.appendChild(dom);
    }
    this.renderMinimap();
  }
  renderMinimap() {
    if (!this.minimapSvg) return;
    clear(this.minimapSvg);
    const box = modelBounds(this.store.model, 40);
    const bounds = box || { x: 0, y: 0, w: 640, h: 420 };
    if (this.store.model.edges.some((edge) => edge.from === edge.to)) {
      bounds.x -= 40;
      bounds.y -= 60;
      bounds.w += 100;
      bounds.h += 90;
    }
    this.lastBounds = bounds;
    this.minimapSvg.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${Math.max(1, bounds.w)} ${Math.max(1, bounds.h)}`);
    const clone = this.sceneLayer.cloneNode(true);
    clone.removeAttribute("class");
    for (const hit of clone.querySelectorAll("[data-hit]")) hit.remove();
    this.minimapSvg.appendChild(clone);
    const indicator = document.createElementNS(SVG_NS, "rect");
    indicator.setAttribute("class", "minimap-view");
    this.minimapIndicator = indicator;
    this.minimapSvg.appendChild(indicator);
  }

  renderOverlay() {
    clear(this.overlayLayer);
    if (!this.store.selection.size) return;
    const scale = this.view.scale || 1;
    const { nodes, edges } = this.store.selectedElements();
    const pad = 4 / scale;
    const ringWidth = 1.6 / scale;
    const handleSize = 9 / scale;
    const half = handleSize / 2;
    for (const edge of edges) {
      const geometry = edgeGeometryFor(this.store.model, edge);
      if (!geometry || !geometry.d) continue;
      const el = document.createElementNS(SVG_NS, "path");
      el.setAttribute("d", geometry.d);
      el.setAttribute("class", "selection-ring edge-ring");
      el.setAttribute("fill", "none");
      el.setAttribute("stroke-width", String(Math.max(8, edge.width + 8) / scale));
      el.setAttribute("pointer-events", "none");
      this.overlayLayer.appendChild(el);
      const waypointSize = 7 / scale;
      for (const [index, point] of (edge.waypoints || []).entries()) {
        const handle = document.createElementNS(SVG_NS, "circle");
        handle.setAttribute("cx", String(point.x));
        handle.setAttribute("cy", String(point.y));
        handle.setAttribute("r", String(waypointSize));
        handle.setAttribute("class", "waypoint-handle");
        handle.setAttribute("data-edge-id", edge.id);
        handle.setAttribute("data-waypoint-index", String(index));
        handle.setAttribute("fill", "#ffffff");
        handle.setAttribute("stroke", "#2877f5");
        handle.setAttribute("stroke-width", String(1.8 / scale));
        handle.style.cursor = "move";
        this.overlayLayer.appendChild(handle);
      }
      const points = geometry.points || (geometry.start && geometry.end ? [geometry.start, geometry.end] : null);
      if (points && points.length >= 2) {
        const addPoint = this.midpointOfPolyline(points);
        if (addPoint) {
          const add = document.createElementNS(SVG_NS, "circle");
          add.setAttribute("cx", String(addPoint.x));
          add.setAttribute("cy", String(addPoint.y));
          add.setAttribute("r", String(5.5 / scale));
          add.setAttribute("class", "waypoint-add-handle");
          add.setAttribute("data-edge-id", edge.id);
          add.setAttribute("data-waypoint-new", "1");
          add.setAttribute("fill", "#2877f5");
          add.setAttribute("stroke", "#ffffff");
          add.setAttribute("stroke-width", String(1.4 / scale));
          add.style.cursor = "copy";
          this.overlayLayer.appendChild(add);
        }
      }
    }
    const single = nodes.length === 1 && edges.length === 0 ? nodes[0] : null;
    for (const node of nodes) {
      const ring = document.createElementNS(SVG_NS, "rect");
      ring.setAttribute("x", String(node.x - pad));
      ring.setAttribute("y", String(node.y - pad));
      ring.setAttribute("width", String(node.w + pad * 2));
      ring.setAttribute("height", String(node.h + pad * 2));
      ring.setAttribute("rx", String(8 / scale));
      ring.setAttribute("class", "selection-ring");
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke-width", String(ringWidth));
      ring.setAttribute("pointer-events", "none");
      this.overlayLayer.appendChild(ring);
    }
    if (!single || single.locked) return;
    for (const handle of RESIZE_HANDLES) {
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(single.x + single.w * handle.fx - half));
      rect.setAttribute("y", String(single.y + single.h * handle.fy - half));
      rect.setAttribute("width", String(handleSize));
      rect.setAttribute("height", String(handleSize));
      rect.setAttribute("rx", String(2 / scale));
      rect.setAttribute("class", "resize-handle");
      rect.setAttribute("data-handle", handle.id);
      rect.setAttribute("data-node-id", single.id);
      rect.setAttribute("fill", "#ffffff");
      rect.setAttribute("stroke", "#2877f5");
      rect.setAttribute("stroke-width", String(1.4 / scale));
      rect.style.cursor = handle.cursor;
      this.overlayLayer.appendChild(rect);
    }
    for (const side of CONNECT_SIDES) {
      const dot = document.createElementNS(SVG_NS, "circle");
      dot.setAttribute("cx", String(single.x + single.w * side.fx));
      dot.setAttribute("cy", String(single.y + single.h * side.fy));
      dot.setAttribute("r", String(7 / scale));
      dot.setAttribute("class", "connect-handle");
      dot.setAttribute("data-connect", side.id);
      dot.setAttribute("data-node-id", single.id);
      dot.setAttribute("stroke-width", String(1.6 / scale));
      dot.style.cursor = "crosshair";
      this.overlayLayer.appendChild(dot);
    }
  }
  applyView() {
    const { tx, ty, scale } = this.view;
    if (this.viewportEl) this.viewportEl.setAttribute("transform", `translate(${tx} ${ty}) scale(${scale})`);
    const settings = this.store.model.settings || {};
    const gridOn = settings.grid !== false;
    this.area.classList.toggle("no-grid", !gridOn);
    const size = Math.max(8, Number(settings.gridSize) || 22) * scale;
    this.area.style.backgroundSize = `${size}px ${size}px`;
    this.area.style.backgroundPosition = `${tx}px ${ty}px`;
    if (this.minimapIndicator) {
      const rect = visibleWorldRect(this.view, this.area.clientWidth, this.area.clientHeight);
      this.minimapIndicator.setAttribute("x", String(rect.x));
      this.minimapIndicator.setAttribute("y", String(rect.y));
      this.minimapIndicator.setAttribute("width", String(Math.max(1, rect.w)));
      this.minimapIndicator.setAttribute("height", String(Math.max(1, rect.h)));
    }
    this.emit("view", { scale, tx, ty });
  }

  setView(view) {
    if (!view) return;
    this.view = { tx: view.tx, ty: view.ty, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale)) };
    this.applyView();
  }

  localPoint(clientX, clientY) {
    const rect = this.svg.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  screenToWorld(clientX, clientY) {
    const local = this.localPoint(clientX, clientY);
    return screenToWorld(this.view, local.x, local.y);
  }

  worldToScreenPoint(x, y) {
    return worldToScreen(this.view, x, y);
  }

  viewCenterWorld() {
    return screenToWorld(this.view, this.area.clientWidth / 2, this.area.clientHeight / 2);
  }

  zoomBy(factor) {
    this.setView(zoomAtView(this.view, factor, this.area.clientWidth / 2, this.area.clientHeight / 2));
  }

  zoomAtClient(factor, clientX, clientY) {
    const local = this.localPoint(clientX, clientY);
    this.setView(zoomAtView(this.view, factor, local.x, local.y));
  }

  resetZoom() {
    const center = this.viewCenterWorld();
    this.setView({ scale: 1, tx: this.area.clientWidth / 2 - center.x, ty: this.area.clientHeight / 2 - center.y });
  }

  panBy(dx, dy) {
    this.setView({ tx: this.view.tx + dx, ty: this.view.ty + dy, scale: this.view.scale });
  }

  centerOn(worldX, worldY) {
    const scale = this.view.scale;
    this.setView({
      scale,
      tx: this.area.clientWidth / 2 - worldX * scale,
      ty: this.area.clientHeight / 2 - worldY * scale
    });
  }

  fit() {
    const box = modelBounds(this.store.model, 48);
    if (!box) {
      this.setView(createView());
      return;
    }
    this.setView(fitBox(box, this.area.clientWidth, this.area.clientHeight, 36));
  }

  fitSelection() {
    const box = selectionBounds(this.store.model, this.store.selection) || modelBounds(this.store.model, 48);
    if (!box) {
      this.fit();
      return;
    }
    this.setView(fitBox(box, this.area.clientWidth, this.area.clientHeight, 72));
  }

  setMarquee(rect) {
    if (!rect) {
      this.marqueeEl.style.display = "none";
      return;
    }
    this.marqueeEl.style.display = "";
    this.marqueeEl.setAttribute("x", String(rect.x));
    this.marqueeEl.setAttribute("y", String(rect.y));
    this.marqueeEl.setAttribute("width", String(rect.w));
    this.marqueeEl.setAttribute("height", String(rect.h));
  }

  midpointOfPolyline(points) {
    if (!Array.isArray(points) || points.length < 2) return null;
    const lengths = [];
    let total = 0;
    for (let index = 0; index < points.length - 1; index += 1) {
      const length = Math.hypot(points[index + 1].x - points[index].x, points[index + 1].y - points[index].y);
      lengths.push(length);
      total += length;
    }
    if (total <= 0) return { x: points[0].x, y: points[0].y };
    const half = total / 2;
    let travelled = 0;
    for (let index = 0; index < lengths.length; index += 1) {
      const length = lengths[index];
      if (travelled + length >= half) {
        const ratio = length > 0 ? (half - travelled) / length : 0;
        return {
          x: points[index].x + (points[index + 1].x - points[index].x) * ratio,
          y: points[index].y + (points[index + 1].y - points[index].y) * ratio
        };
      }
      travelled += length;
    }
    return points[points.length - 1];
  }

  setPreviewPath(points) {
    if (!points || points.length < 2) {
      this.previewEl.style.display = "none";
      return;
    }
    const screenPoints = points.map((point) => worldToScreen(this.view, point.x, point.y));
    const d = screenPoints
      .map((point, index) => `${index === 0 ? "M" : "L"} ${Math.round(point.x * 10) / 10} ${Math.round(point.y * 10) / 10}`)
      .join(" ");
    this.previewEl.style.display = "";
    this.previewEl.setAttribute("d", d);
  }
  startLabelEdit(kind, id) {
    this.closeEditor();
    const model = this.store.model;
    let node = null;
    let edge = null;
    let center = null;
    let width = 140;
    let maxLength = 300;
    if (kind === "node") {
      node = getNode(model, id);
      if (!node || node.locked) return;
      center = worldToScreen(this.view, node.x + node.w / 2, node.y + node.h / 2);
      width = Math.max(120, Math.min(360, node.w * this.view.scale));
    } else if (kind === "edge") {
      edge = getEdge(model, id);
      if (!edge) return;
      const from = getNode(model, edge.from);
      const to = getNode(model, edge.to);
      if (!from || !to) return;
      const mid = edgeMidpoint(edge, from, to);
      center = worldToScreen(this.view, mid.x, mid.y);
      width = 170;
      maxLength = 160;
    } else {
      return;
    }
    const input = document.createElement("input");
    input.type = "text";
    input.className = "text-input label-editor-input";
    input.maxLength = maxLength;
    input.value = node ? node.label || "" : edge.label || "";
    input.setAttribute("data-testid", "label-editor");
    input.setAttribute("aria-label", "Label");
    input.style.left = `${center.x}px`;
    input.style.top = `${center.y}px`;
    input.style.width = `${width}px`;
    this.area.appendChild(input);
    this.editor = { input, kind, id, original: input.value, closed: false };
    const finish = (commit) => {
      if (!this.editor || this.editor.closed) return;
      this.editor.closed = true;
      const value = input.value.trim();
      const target = this.editor;
      this.closeEditor();
      if (!commit || value === target.original) return;
      if (target.kind === "node") this.store.updateNode(target.id, { label: value }, { mergeKey: `label:${target.id}` });
      else this.store.updateEdge(target.id, { label: value }, { mergeKey: `label:${target.id}` });
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("pointerdown", (event) => event.stopPropagation());
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  }

  closeEditor() {
    if (this.editor?.input?.isConnected) this.editor.input.remove();
    this.editor = null;
  }

  destroy() {
    this.closeEditor();
    if (this.raf) window.cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
