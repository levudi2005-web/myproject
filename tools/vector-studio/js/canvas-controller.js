// Vector Studio canvas controller: viewport, tools (select, direct, hand, pen, pencil,
// shapes, text), smart guides, free drawing, pen tool and Bezier anchor editing.
// All Fabric access goes through engine/fabric-adapter.js and engine/shapes.js.

import { uid, clamp } from "../../_shared/js/util.js";
import {
  initEngine,
  createFabricCanvas,
  snapshotCanvas,
  rebuildCanvas,
  syncCanvasSize,
  objectsById,
  orderedSelection
} from "./engine/fabric-adapter.js";
import { createShape, resizeDraftShape, reshapeLineDraft } from "./engine/shapes.js";
import { anchorsToSegments, segmentsToPathData, segmentsToAnchors } from "./engine/path.js";
import { objectWorldSegments, pathFromWorldData } from "./engine/geometry.js";
import { renderArtboardLayer, renderRulers } from "./artboard-layer.js";

export const DRAW_TOOLS = new Set([
  "rect", "roundRect", "ellipse", "circle", "triangle", "polygon", "star",
  "line", "arrow", "diamond", "hexagon", "speech"
]);

const DEFAULT_SHAPE_SIZE = {
  rect: [160, 110], roundRect: [160, 110], ellipse: [150, 110], circle: [120, 120],
  triangle: [140, 120], polygon: [130, 130], star: [140, 140], diamond: [120, 120],
  hexagon: [140, 130], speech: [170, 130], line: [160, 0], arrow: [160, 0]
};

const ANCHOR_NS = "http://www.w3.org/2000/svg";

function isTyping(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export class CanvasController {
  constructor({
    canvasArea,
    fabricCanvasEl,
    artboardCanvas,
    guideCanvas,
    anchorOverlay,
    anchorToolbar,
    rulerTop,
    rulerLeft,
    store,
    onCommit = () => {},
    onToolChange = () => {},
    onViewportChange = () => {}
  }) {
    this.canvasArea = canvasArea;
    this.fabricCanvasEl = fabricCanvasEl;
    this.artboardCanvas = artboardCanvas;
    this.guideCanvas = guideCanvas;
    this.anchorOverlay = anchorOverlay;
    this.anchorToolbar = anchorToolbar;
    this.rulerTop = rulerTop;
    this.rulerLeft = rulerLeft;
    this.store = store;
    this.onCommit = onCommit;
    this.onToolChange = onToolChange;
    this.onViewportChange = onViewportChange;
    this.fabric = null;
    this.canvas = null;
    this.tool = "select";
    this.style = { fill: "#2877f5", stroke: "#101f68", strokeWidth: 2, textColor: "#101f68" };
    this.size = { w: 1, h: 1 };
    this.pan = null;
    this.spaceDown = false;
    this.draft = null;
    this.pen = { anchors: [], closed: false, dragging: null, preview: null };
    this.anchorState = null;
    this.smartGuides = { x: null, y: null };
    this.rebuildToken = 0;
    this.observer = null;
    this.suppressSelectionSync = false;
    this.disposed = false;
    this.boundKeyDown = (event) => this.handleKeyDown(event);
    this.boundKeyUp = (event) => this.handleKeyUp(event);
  }

  async init() {
    this.fabric = await initEngine();
    this.canvas = createFabricCanvas(this.fabricCanvasEl);
    this.canvas.upperCanvasEl.setAttribute("data-testid", "fabric-canvas");
    this.canvas.upperCanvasEl.setAttribute("tabindex", "0");
    this.measure();
    this.bindFabricEvents();
    this.bindDomEvents();
    this.bindAnchorToolbar();
    if (typeof ResizeObserver === "function") {
      this.observer = new ResizeObserver(() => {
        this.measure();
        this.renderOverlay();
      });
      this.observer.observe(this.canvasArea);
    }
    this.applyToolFlags();
    this.renderOverlay();
  }

  measure() {
    if (!this.canvasArea) return;
    const width = Math.max(50, this.canvasArea.clientWidth);
    const height = Math.max(50, this.canvasArea.clientHeight);
    this.size = { w: width, h: height };
    syncCanvasSize(this.canvas, width, height);
    if (this.anchorOverlay) {
      this.anchorOverlay.setAttribute("width", String(width));
      this.anchorOverlay.setAttribute("height", String(height));
      this.anchorOverlay.setAttribute("viewBox", `0 0 ${width} ${height}`);
    }
    if (this.guideCanvas) {
      const dpr = window.devicePixelRatio || 1;
      this.guideCanvas.width = Math.max(1, Math.round(width * dpr));
      this.guideCanvas.height = Math.max(1, Math.round(height * dpr));
      this.guideCanvas.style.width = `${width}px`;
      this.guideCanvas.style.height = `${height}px`;
    }
  }

  dispose() {
    this.disposed = true;
    document.removeEventListener("keydown", this.boundKeyDown);
    document.removeEventListener("keyup", this.boundKeyUp);
    if (this.observer) this.observer.disconnect();
    this.exitAnchorEditing({ restore: false });
    this.cancelPen();
    if (this.canvas) this.canvas.dispose();
  }

  bindDomEvents() {
    document.addEventListener("keydown", this.boundKeyDown);
    document.addEventListener("keyup", this.boundKeyUp);
  }

  handleKeyDown(event) {
    if (event.code === "Space" && !isTyping(event.target)) {
      this.spaceDown = true;
      if (!this.pan) {
        this.canvas.defaultCursor = "grab";
        this.canvas.skipTargetFind = true;
        this.canvas.selection = false;
      }
    }
  }

  handleKeyUp(event) {
    if (event.code === "Space") {
      this.spaceDown = false;
      if (!this.pan) this.applyToolFlags();
    }
  }

  // ---- viewport -----------------------------------------------------------

  scenePointFromEvent(e) {
    const rect = this.canvas.upperCanvasEl.getBoundingClientRect();
    const vpt = this.canvas.viewportTransform;
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;
    return { x: (cssX - vpt[4]) / vpt[0], y: (cssY - vpt[5]) / vpt[3] };
  }

  pointer(e) {
    return this.scenePointFromEvent(e);
  }

  worldToScreen(x, y) {
    const vpt = this.canvas.viewportTransform;
    return { x: x * vpt[0] + vpt[4], y: y * vpt[3] + vpt[5] };
  }

  viewCenterWorld() {
    const rect = this.canvas.upperCanvasEl.getBoundingClientRect();
    return this.scenePointFromEvent({
      clientX: rect.left + this.size.w / 2,
      clientY: rect.top + this.size.h / 2
    });
  }

  setZoom(zoom, cx = null, cy = null) {
    const c = this.canvas;
    const next = clamp(Number(zoom) || 1, 0.02, 40);
    const point = new this.fabric.Point(cx === null ? this.size.w / 2 : cx, cy === null ? this.size.h / 2 : cy);
    c.zoomToPoint(point, next);
    this.renderOverlay();
    this.onViewportChange(c.getZoom());
  }

  zoomBy(factor) {
    this.setZoom(this.canvas.getZoom() * factor);
  }

  fitRect(rect, padding = 48) {
    if (!rect || !Number.isFinite(rect.w) || !Number.isFinite(rect.h)) return;
    const zoom = clamp(
      Math.min((this.size.w - padding * 2) / Math.max(1, rect.w), (this.size.h - padding * 2) / Math.max(1, rect.h)),
      0.02,
      40
    );
    const vpt = [zoom, 0, 0, zoom, 0, 0];
    vpt[4] = this.size.w / 2 - (rect.x + rect.w / 2) * zoom;
    vpt[5] = this.size.h / 2 - (rect.y + rect.h / 2) * zoom;
    this.canvas.setViewportTransform(vpt);
    this.renderOverlay();
    this.onViewportChange(zoom);
  }

  fitToSelection() {
    const objects = this.canvas.getActiveObjects();
    if (!objects.length) return false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const obj of objects) {
      const b = obj.getBoundingRect(true, true);
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.left + b.width);
      maxY = Math.max(maxY, b.top + b.height);
    }
    this.fitRect({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, 80);
    return true;
  }

  fitToArtboard(artboard = null) {
    const target = artboard || this.store.currentArtboard();
    if (!target) return;
    this.fitRect({ x: target.x, y: target.y, w: target.w, h: target.h }, 72);
  }

  fitToAll() {
    const artboards = this.store.model.artboards || [];
    if (!artboards.length) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const a of artboards) {
      minX = Math.min(minX, a.x);
      minY = Math.min(minY, a.y);
      maxX = Math.max(maxX, a.x + a.w);
      maxY = Math.max(maxY, a.y + a.h);
    }
    this.fitRect({ x: minX, y: minY, w: maxX - minX, h: maxY - minY }, 56);
  }

  renderOverlay() {
    if (!this.canvas || this.disposed) return;
    const vpt = this.canvas.viewportTransform;
    renderArtboardLayer(this.artboardCanvas, this.size.w, this.size.h, this.store.model, vpt);
    renderRulers(this.rulerTop, this.rulerLeft, this.size.w, this.size.h, vpt, {
      showRulers: this.store.model.settings?.showRulers !== false
    });
    this.renderAnchorOverlay();
    this.drawGuides();
  }

  // ---- fabric events & sync ------------------------------------------------

  bindFabricEvents() {
    const c = this.canvas;
    c.on("mouse:wheel", (opt) => {
      const e = opt.e;
      e.preventDefault();
      e.stopPropagation();
      const rect = c.upperCanvasEl.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const zoom = clamp(c.getZoom() * Math.exp(-e.deltaY * 0.0015), 0.02, 40);
      c.zoomToPoint(new this.fabric.Point(px, py), zoom);
      this.renderOverlay();
      this.onViewportChange(c.getZoom());
    });
    c.on("mouse:down", (opt) => this.onMouseDown(opt));
    c.on("mouse:move", (opt) => this.onMouseMove(opt));
    c.on("mouse:up", (opt) => this.onMouseUp(opt));
    c.on("mouse:dblclick", (opt) => this.onDoubleClick(opt));
    c.on("path:created", (opt) => this.onFreeDrawCreated(opt));
    c.on("object:modified", (opt) => this.onObjectModified(opt));
    c.on("object:moving", (opt) => this.onObjectMoving(opt));
    c.on("selection:created", () => this.syncSelectionFromCanvas());
    c.on("selection:updated", () => this.syncSelectionFromCanvas());
    c.on("selection:cleared", () => this.syncSelectionFromCanvas());
    c.on("text:editing:exited", () => {
      this.commit("history.edit");
    });
  }

  commit(labelKey, options = {}) {
    const objects = snapshotCanvas(this.canvas);
    this.store.capture(labelKey, objects, options);
    this.onCommit(labelKey);
  }

  syncSelectionFromCanvas() {
    if (this.suppressSelectionSync) return;
    const ids = this.canvas
      .getActiveObjects()
      .map((obj) => obj.id)
      .filter(Boolean);
    this.store.setSelection(ids);
    if (this.tool === "direct") {
      const activeId = ids.length === 1 ? ids[0] : null;
      if (!this.anchorState || this.anchorState.objectId !== activeId) this.enterAnchorEditing();
      else this.renderAnchorOverlay();
    }
  }

  applySelectionByIds(ids) {
    if (!ids || !ids.length) return;
    const objects = orderedSelection(this.canvas, ids);
    if (!objects.length) return;
    this.suppressSelectionSync = true;
    try {
      if (objects.length === 1) {
        this.canvas.setActiveObject(objects[0]);
      } else {
        const selection = new this.fabric.ActiveSelection(objects, { canvas: this.canvas });
        this.canvas.setActiveObject(selection);
      }
      this.canvas.requestRenderAll();
    } catch {
      /* selection may fail for objects removed mid-render */
    } finally {
      this.suppressSelectionSync = false;
    }
  }

  async rebuild(scene) {
    const token = ++this.rebuildToken;
    this.exitAnchorEditing({ restore: false });
    this.cancelPen();
    this.draft = null;
    this.clearGuides();
    const objects = await rebuildCanvas(this.canvas, scene.objects || []);
    if (token !== this.rebuildToken) return;
    const ids = [...this.store.selection];
    if (ids.length) this.applySelectionByIds(ids);
    this.renderOverlay();
    if (this.tool === "direct") this.enterAnchorEditing();
    return objects;
  }

  applyToolFlags() {
    const c = this.canvas;
    if (!c) return;
    const tool = this.tool;
    const select = tool === "select";
    const direct = tool === "direct";
    const pencil = tool === "pencil";
    c.selection = select;
    c.skipTargetFind = !select && !direct;
    c.isDrawingMode = pencil;
    if (pencil) {
      c.freeDrawingBrush = new this.fabric.PencilBrush(c);
      c.freeDrawingBrush.color = this.style.stroke || "#101f68";
      c.freeDrawingBrush.width = clamp(Number(this.style.strokeWidth) || 3, 1, 60);
      c.defaultCursor = "crosshair";
    } else {
      c.defaultCursor = tool === "hand" ? "grab" : tool === "select" ? "default" : "crosshair";
    }
    c.requestRenderAll();
  }

  setTool(tool) {
    if (tool === this.tool) {
      this.onToolChange(tool);
      return;
    }
    if (this.tool === "pen") this.cancelPen();
    if (this.tool === "direct") this.exitAnchorEditing();
    this.tool = tool;
    if (tool !== "select" && tool !== "direct" && this.canvas.getActiveObjects().length) {
      this.canvas.discardActiveObject();
    }
    this.applyToolFlags();
    if (tool === "direct") {
      const ids = [...this.store.selection];
      if (ids.length === 1) this.applySelectionByIds(ids);
      this.enterAnchorEditing();
    }
    this.onToolChange(tool);
  }

  setStyle(patch) {
    this.style = { ...this.style, ...patch };
    if (this.tool === "pencil") this.applyToolFlags();
  }

  // ---- pointer interaction -------------------------------------------------

  snapPoint(point) {
    const settings = this.store.model.settings || {};
    if (settings.snap === false) return { ...point };
    const grid = Math.max(1, Number(settings.gridSize) || 10);
    return { x: Math.round(point.x / grid) * grid, y: Math.round(point.y / grid) * grid };
  }

  startPan(e) {
    this.pan = { clientX: e.clientX, clientY: e.clientY, vpt: [...this.canvas.viewportTransform] };
    this.canvas.selection = false;
    this.canvas.skipTargetFind = true;
    this.canvas.setCursor("grabbing");
  }

  movePan(e) {
    if (!this.pan) return;
    const vpt = [...this.pan.vpt];
    vpt[4] = this.pan.vpt[4] + (e.clientX - this.pan.clientX);
    vpt[5] = this.pan.vpt[5] + (e.clientY - this.pan.clientY);
    this.canvas.setViewportTransform(vpt);
    this.renderOverlay();
  }

  endPan() {
    if (!this.pan) return;
    this.pan = null;
    this.applyToolFlags();
  }

  onMouseDown(opt) {
    const e = opt.e;
    if (e.button === 1 || this.spaceDown || this.tool === "hand") {
      e.preventDefault();
      this.startPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (this.tool === "pen") {
      this.penDown(e);
      return;
    }
    if (this.tool === "pencil") return;
    if (this.tool === "text") {
      this.createTextAt(e);
      return;
    }
    if (DRAW_TOOLS.has(this.tool)) this.startShapeDraft(e);
  }

  onMouseMove(opt) {
    const e = opt.e;
    if (this.pan) {
      this.movePan(e);
      return;
    }
    if (this.draft) {
      this.updateShapeDraft(e);
      return;
    }
    if (this.tool === "pen" && this.pen.dragging !== null) this.penDrag(e);
  }

  onMouseUp(opt) {
    const e = opt.e;
    if (this.pan) {
      this.endPan();
      return;
    }
    if (this.draft) {
      this.finishShapeDraft(e);
      return;
    }
    if (this.tool === "pen" && this.pen.dragging !== null) {
      this.pen.dragging = null;
      this.updatePenPreview();
    }
  }

  onDoubleClick() {
    if (this.tool === "pen") this.finishPen();
  }

  // ---- shape drawing -------------------------------------------------------

  shapeStyle() {
    const kind = this.tool;
    const style = { fill: this.style.fill, stroke: this.style.stroke, strokeWidth: this.style.strokeWidth };
    if (kind === "line" || kind === "arrow") {
      style.fill = null;
      style.stroke = this.style.stroke || "#101f68";
      style.strokeWidth = Math.max(1, Number(this.style.strokeWidth) || 2);
    }
    return style;
  }

  startShapeDraft(e) {
    const p = this.snapPoint(this.pointer(e));
    const kind = this.tool;
    const obj = createShape(this.fabric, kind, { x: p.x, y: p.y, w: 2, h: 2, ...this.shapeStyle() });
    if (!obj) return;
    this.canvas.add(obj);
    this.draft = { kind, start: p, obj, moved: false };
    this.canvas.requestRenderAll();
  }

  updateShapeDraft(e) {
    const d = this.draft;
    if (!d) return;
    const p = this.snapPoint(this.pointer(e));
    d.moved = Math.hypot(p.x - d.start.x, p.y - d.start.y) > 3 / this.canvas.getZoom();
    if (d.kind === "line" || d.kind === "arrow") {
      const replacement = reshapeLineDraft(this.fabric, d.obj, d.kind, d.start, p);
      this.canvas.remove(d.obj);
      this.canvas.add(replacement);
      d.obj = replacement;
    } else {
      resizeDraftShape(this.fabric, d.obj, d.kind, d.start, p, { keepSquare: Boolean(e.shiftKey) });
    }
    this.canvas.requestRenderAll();
  }

  finishShapeDraft() {
    const d = this.draft;
    if (!d) return;
    this.draft = null;
    let obj = d.obj;
    if (!d.moved) {
      const [w, h] = DEFAULT_SHAPE_SIZE[d.kind] || [140, 100];
      this.canvas.remove(obj);
      obj = createShape(this.fabric, d.kind, { x: d.start.x, y: d.start.y, w, h, ...this.shapeStyle() });
      if (!obj) return;
      this.canvas.add(obj);
    }
    obj.setCoords();
    this.canvas.requestRenderAll();
    this.canvas.setActiveObject(obj);
    this.commit("history.add");
    this.setTool("select");
    this.canvas.setActiveObject(obj);
  }

  createTextAt(e) {
    const p = this.snapPoint(this.pointer(e));
    const obj = createShape(this.fabric, "text", {
      x: p.x,
      y: p.y,
      w: 240,
      fill: this.style.textColor || "#101f68"
    });
    if (!obj) return;
    this.canvas.add(obj);
    this.canvas.requestRenderAll();
    this.canvas.setActiveObject(obj);
    this.commit("history.add");
    this.tool = "select";
    this.applyToolFlags();
    this.onToolChange("select");
    this.canvas.setActiveObject(obj);
    try {
      obj.enterEditing();
      obj.selectAll();
    } catch {
      /* editing may fail if object is not rendered yet */
    }
  }

  onFreeDrawCreated(opt) {
    const obj = opt.path;
    if (!obj) return;
    obj.set({
      fill: null,
      stroke: this.style.stroke || "#101f68",
      strokeWidth: Math.max(1, Number(this.style.strokeWidth) || 3),
      strokeLineCap: "round",
      strokeLineJoin: "round"
    });
    obj.id = uid("obj");
    obj.name = "Brush stroke";
    obj.locked = false;
    obj.setCoords();
    this.canvas.requestRenderAll();
    this.commit("history.add");
  }

  // ---- snapping, smart guides & object events ------------------------------

  onObjectModified(opt) {
    const target = opt.target;
    if (target) target.setCoords();
    this.clearGuides();
    this.commit("history.edit");
    if (this.tool === "direct") this.enterAnchorEditing();
  }

  onObjectMoving(opt) {
    if (this.pan || !opt.target) return;
    const obj = opt.target;
    const settings = this.store.model.settings || {};
    if (settings.snap !== false && Math.abs((obj.angle || 0) % 360) < 0.01) {
      const size = Math.max(1, Number(settings.gridSize) || 10);
      obj.set({ left: Math.round(obj.left / size) * size, top: Math.round(obj.top / size) * size });
    }
    if (obj.type === "activeSelection") {
      this.clearGuides();
      return;
    }
    const zoom = this.canvas.getZoom();
    const threshold = 6 / zoom;
    const bounds = obj.getBoundingRect(true, true);
    const moving = {
      xs: [bounds.left, bounds.left + bounds.width / 2, bounds.left + bounds.width],
      ys: [bounds.top, bounds.top + bounds.height / 2, bounds.top + bounds.height]
    };
    const targets = { xs: [], ys: [] };
    for (const artboard of this.store.model.artboards || []) {
      targets.xs.push(artboard.x, artboard.x + artboard.w / 2, artboard.x + artboard.w);
      targets.ys.push(artboard.y, artboard.y + artboard.h / 2, artboard.y + artboard.h);
    }
    for (const other of this.canvas.getObjects()) {
      if (other === obj) continue;
      const b = other.getBoundingRect(true, true);
      targets.xs.push(b.left, b.left + b.width / 2, b.left + b.width);
      targets.ys.push(b.top, b.top + b.height / 2, b.top + b.height);
    }
    let bestX = null;
    for (const mx of moving.xs) {
      for (const tx of targets.xs) {
        const d = tx - mx;
        if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, line: tx };
      }
    }
    let bestY = null;
    for (const my of moving.ys) {
      for (const ty of targets.ys) {
        const d = ty - my;
        if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, line: ty };
      }
    }
    if (bestX) obj.set({ left: obj.left + bestX.d });
    if (bestY) obj.set({ top: obj.top + bestY.d });
    obj.setCoords();
    this.smartGuides = { x: bestX ? bestX.line : null, y: bestY ? bestY.line : null };
    this.drawGuides();
  }

  clearGuides() {
    this.smartGuides = { x: null, y: null };
    this.drawGuides();
  }

  drawGuides() {
    const canvas = this.guideCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.canvas) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const vpt = this.canvas.viewportTransform;
    ctx.strokeStyle = "#e11d48";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    if (this.smartGuides.x !== null) {
      const x = Math.round(this.smartGuides.x * vpt[0] + vpt[4]) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.size.h);
      ctx.stroke();
    }
    if (this.smartGuides.y !== null) {
      const y = Math.round(this.smartGuides.y * vpt[3] + vpt[5]) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(this.size.w, y);
      ctx.stroke();
    }
  }

  // ---- pen tool -------------------------------------------------------------

  penSegments() {
    const anchors = this.pen.anchors;
    if (!anchors.length) return [];
    return anchorsToSegments([
      {
        closed: this.pen.closed,
        anchors: anchors.map((anchor) => ({
          x: anchor.x,
          y: anchor.y,
          in: anchor.in ? [...anchor.in] : null,
          out: anchor.out ? [...anchor.out] : null
        }))
      }
    ]);
  }

  updatePenPreview() {
    if (this.pen.preview) {
      this.canvas.remove(this.pen.preview);
      this.pen.preview = null;
    }
    if (this.pen.anchors.length < 2) {
      this.canvas.requestRenderAll();
      return;
    }
    const d = segmentsToPathData(this.penSegments(), 2);
    if (!d) return;
    const preview = new this.fabric.Path(d, {
      fill: this.pen.closed ? this.style.fill : null,
      stroke: this.style.stroke || "#101f68",
      strokeWidth: Math.max(1, Number(this.style.strokeWidth) || 2),
      strokeLineCap: "round",
      strokeLineJoin: "round",
      selectable: false,
      evented: false,
      opacity: 0.85
    });
    this.canvas.add(preview);
    this.pen.preview = preview;
    this.canvas.requestRenderAll();
  }

  penDown(e) {
    const p = this.snapPoint(this.pointer(e));
    const anchors = this.pen.anchors;
    const zoom = this.canvas.getZoom();
    if (anchors.length >= 2 && Math.hypot(p.x - anchors[0].x, p.y - anchors[0].y) < 10 / zoom) {
      this.pen.closed = true;
      this.finishPen();
      return;
    }
    anchors.push({ x: p.x, y: p.y, in: null, out: null });
    this.pen.dragging = anchors.length - 1;
    this.updatePenPreview();
  }

  penDrag(e) {
    const idx = this.pen.dragging;
    if (idx === null || idx === undefined) return;
    const anchor = this.pen.anchors[idx];
    if (!anchor) return;
    const p = this.pointer(e);
    const zoom = this.canvas.getZoom();
    if (Math.hypot(p.x - anchor.x, p.y - anchor.y) > 3 / zoom) {
      anchor.out = [p.x, p.y];
      anchor.in = [2 * anchor.x - p.x, 2 * anchor.y - p.y];
    } else {
      anchor.out = null;
      anchor.in = null;
    }
    this.updatePenPreview();
  }

  finishPen() {
    const anchors = this.pen.anchors.filter(
      (anchor, index, list) =>
        index === 0 || anchor.in || anchor.out || Math.hypot(anchor.x - list[index - 1].x, anchor.y - list[index - 1].y) > 0.01
    );
    if (anchors.length < 2) {
      this.cancelPen();
      return;
    }
    if (this.pen.preview) {
      this.canvas.remove(this.pen.preview);
      this.pen.preview = null;
    }
    const closed = this.pen.closed;
    const d = segmentsToPathData(anchorsToSegments([{ anchors, closed }]), 2);
    this.pen = { anchors: [], closed: false, dragging: null, preview: null };
    if (!d) return;
    const obj = new this.fabric.Path(d, {
      fill: closed ? this.style.fill : null,
      stroke: this.style.stroke || "#101f68",
      strokeWidth: Math.max(1, Number(this.style.strokeWidth) || 2),
      strokeLineCap: "round",
      strokeLineJoin: "round"
    });
    obj.id = uid("obj");
    obj.name = "Path";
    obj.locked = false;
    obj.setCoords();
    this.canvas.add(obj);
    this.canvas.requestRenderAll();
    this.commit("history.add");
    this.tool = "select";
    this.applyToolFlags();
    this.onToolChange("select");
    this.canvas.setActiveObject(obj);
  }

  cancelPen() {
    if (this.pen?.preview && this.canvas) this.canvas.remove(this.pen.preview);
    this.pen = { anchors: [], closed: false, dragging: null, preview: null };
    if (this.canvas) this.canvas.requestRenderAll();
  }

  // ---- direct selection: anchor & Bezier editing ---------------------------

  enterAnchorEditing() {
    this.exitAnchorEditing({ restore: true });
    if (this.tool !== "direct" || !this.canvas) return;
    const active = this.canvas.getActiveObjects();
    if (active.length !== 1) {
      this.renderAnchorOverlay();
      return;
    }
    const obj = active[0];
    if (!["path", "polygon"].includes(obj.type)) {
      this.renderAnchorOverlay();
      return;
    }
    const segments = objectWorldSegments(obj);
    if (!segments.length) {
      this.renderAnchorOverlay();
      return;
    }
    this.anchorState = {
      objectId: obj.id,
      original: obj,
      subpaths: segmentsToAnchors(segments),
      selected: null,
      preview: null,
      committed: false,
      pendingDrag: null
    };
    this.renderAnchorOverlay();
  }

  exitAnchorEditing({ restore = true } = {}) {
    const state = this.anchorState;
    if (!state) return;
    if (state.preview) {
      try {
        this.canvas.remove(state.preview);
      } catch {
        /* ignore */
      }
    }
    if (restore && state.original && !state.committed) state.original.visible = true;
    this.anchorState = null;
    this.clearAnchorOverlayDom();
    if (this.canvas) this.canvas.requestRenderAll();
  }

  clearAnchorOverlayDom() {
    if (this.anchorOverlay) {
      while (this.anchorOverlay.firstChild) this.anchorOverlay.removeChild(this.anchorOverlay.firstChild);
    }
    if (this.anchorToolbar) this.anchorToolbar.hidden = true;
  }

  segmentMidpoint(a, b) {
    if (a.out || b.in) {
      const p0 = { x: a.x, y: a.y };
      const c1 = a.out ? { x: a.out[0], y: a.out[1] } : p0;
      const p3 = { x: b.x, y: b.y };
      const c2 = b.in ? { x: b.in[0], y: b.in[1] } : p3;
      const t = 0.5;
      const mt = 0.5;
      return {
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y
      };
    }
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  svgCircle(className, x, y, r) {
    const circle = document.createElementNS(ANCHOR_NS, "circle");
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", String(r));
    circle.setAttribute("class", className);
    return circle;
  }

  renderAnchorOverlay() {
    if (!this.anchorOverlay) return;
    this.clearAnchorOverlayDom();
    const state = this.anchorState;
    if (!state || this.tool !== "direct") return;
    const svg = this.anchorOverlay;
    for (let s = 0; s < state.subpaths.length; s += 1) {
      const sp = state.subpaths[s];
      const n = sp.anchors.length;
      if (!n) continue;
      const segmentCount = sp.closed ? n : n - 1;
      for (let i = 0; i < segmentCount; i += 1) {
        const a = sp.anchors[i];
        const b = sp.anchors[(i + 1) % n];
        const mid = this.segmentMidpoint(a, b);
        const screen = this.worldToScreen(mid.x, mid.y);
        const add = this.svgCircle("anchor-add", screen.x, screen.y, 4.5);
        add.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.insertAnchor(s, i);
        });
        svg.appendChild(add);
      }
      for (let i = 0; i < n; i += 1) {
        const anchor = sp.anchors[i];
        const anchorScreen = this.worldToScreen(anchor.x, anchor.y);
        for (const kind of ["in", "out"]) {
          const handle = anchor[kind];
          if (!handle) continue;
          const hs = this.worldToScreen(handle[0], handle[1]);
          const line = document.createElementNS(ANCHOR_NS, "line");
          line.setAttribute("x1", String(anchorScreen.x));
          line.setAttribute("y1", String(anchorScreen.y));
          line.setAttribute("x2", String(hs.x));
          line.setAttribute("y2", String(hs.y));
          line.setAttribute("class", "anchor-handle-line");
          svg.appendChild(line);
          const handleCircle = this.svgCircle("anchor-handle", hs.x, hs.y, 4);
          handleCircle.addEventListener("pointerdown", (event) => this.startAnchorDrag(event, s, i, kind));
          svg.appendChild(handleCircle);
        }
        const selected = state.selected && state.selected.s === s && state.selected.i === i;
        const point = this.svgCircle(`anchor-point${selected ? " is-selected" : ""}`, anchorScreen.x, anchorScreen.y, 5.5);
        point.addEventListener("pointerdown", (event) => this.startAnchorDrag(event, s, i, "anchor"));
        svg.appendChild(point);
      }
    }
    if (this.anchorToolbar && state.selected) this.anchorToolbar.hidden = false;
  }

  startAnchorDrag(event, s, i, kind) {
    event.preventDefault();
    event.stopPropagation();
    const state = this.anchorState;
    if (!state) return;
    state.selected = { s, i };
    const sp = state.subpaths[s];
    const anchor = sp?.anchors[i];
    if (!anchor) return;
    const startWorld = this.scenePointFromEvent(event);
    state.pendingDrag = {
      s,
      i,
      kind,
      startWorld,
      start: {
        x: anchor.x,
        y: anchor.y,
        in: anchor.in ? [...anchor.in] : null,
        out: anchor.out ? [...anchor.out] : null
      },
      moved: false
    };
    this.renderAnchorOverlay();
    const onMove = (moveEvent) => this.anchorDragMove(moveEvent);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      this.anchorDragEnd();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  anchorDragMove(event) {
    const state = this.anchorState;
    const drag = state?.pendingDrag;
    if (!drag) return;
    const p = this.pointer(event);
    const dx = p.x - drag.startWorld.x;
    const dy = p.y - drag.startWorld.y;
    if (Math.hypot(dx, dy) > 0.5 / this.canvas.getZoom()) drag.moved = true;
    if (!drag.moved) return;
    const anchor = state.subpaths[drag.s]?.anchors[drag.i];
    if (!anchor) return;
    if (drag.kind === "anchor") {
      anchor.x = drag.start.x + dx;
      anchor.y = drag.start.y + dy;
      anchor.in = drag.start.in ? [drag.start.in[0] + dx, drag.start.in[1] + dy] : null;
      anchor.out = drag.start.out ? [drag.start.out[0] + dx, drag.start.out[1] + dy] : null;
    } else {
      anchor[drag.kind] = [p.x, p.y];
    }
    this.rebuildAnchorPreview();
    this.renderAnchorOverlay();
  }

  anchorDragEnd() {
    const drag = this.anchorState?.pendingDrag;
    if (this.anchorState) this.anchorState.pendingDrag = null;
    if (!drag) return;
    if (drag.moved) this.finalizeAnchorEdit("history.edit");
    else this.renderAnchorOverlay();
  }

  rebuildAnchorPreview() {
    const state = this.anchorState;
    if (!state || !state.original) return;
    if (state.preview) {
      this.canvas.remove(state.preview);
      state.preview = null;
    }
    const d = segmentsToPathData(anchorsToSegments(state.subpaths), 3);
    if (!d) return;
    const preview = pathFromWorldData(d, state.original, this.fabric, {});
    preview.id = state.original.id;
    preview.name = state.original.name;
    preview.locked = false;
    preview.selectable = false;
    preview.evented = false;
    state.original.visible = false;
    this.canvas.add(preview);
    state.preview = preview;
    this.canvas.requestRenderAll();
  }

  finalizeAnchorEdit(labelKey = "history.edit") {
    const state = this.anchorState;
    if (!state || !state.original) return;
    const d = segmentsToPathData(anchorsToSegments(state.subpaths), 3);
    if (!d) return;
    const original = state.original;
    const finalPath = pathFromWorldData(d, original, this.fabric, {});
    finalPath.id = original.id;
    finalPath.name = original.name;
    finalPath.locked = false;
    finalPath.setCoords();
    if (state.preview) {
      this.canvas.remove(state.preview);
      state.preview = null;
    }
    this.canvas.remove(original);
    this.canvas.add(finalPath);
    state.original = finalPath;
    state.committed = true;
    this.canvas.requestRenderAll();
    this.suppressSelectionSync = true;
    try {
      this.canvas.setActiveObject(finalPath);
    } catch {
      /* ignore */
    }
    this.suppressSelectionSync = false;
    this.commit(labelKey);
    this.anchorState.subpaths = segmentsToAnchors(objectWorldSegments(finalPath));
    this.anchorState.committed = false;
    this.renderAnchorOverlay();
    this.canvas.requestRenderAll();
  }

  insertAnchor(s, i) {
    const state = this.anchorState;
    if (!state) return;
    const sp = state.subpaths[s];
    const anchors = sp?.anchors;
    if (!anchors) return;
    const n = anchors.length;
    const a = anchors[i];
    const b = anchors[(i + 1) % n];
    if (!a || !b) return;
    if (a.out || b.in) {
      const p0 = { x: a.x, y: a.y };
      const p3 = { x: b.x, y: b.y };
      const c1 = a.out ? { x: a.out[0], y: a.out[1] } : p0;
      const c2 = b.in ? { x: b.in[0], y: b.in[1] } : p3;
      const m0 = { x: (p0.x + c1.x) / 2, y: (p0.y + c1.y) / 2 };
      const m1 = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 };
      const m2 = { x: (c2.x + p3.x) / 2, y: (c2.y + p3.y) / 2 };
      const m3 = { x: (m0.x + m1.x) / 2, y: (m0.y + m1.y) / 2 };
      const m4 = { x: (m1.x + m2.x) / 2, y: (m1.y + m2.y) / 2 };
      const mid = { x: (m3.x + m4.x) / 2, y: (m3.y + m4.y) / 2 };
      a.out = [m0.x, m0.y];
      b.in = [m2.x, m2.y];
      anchors.splice(i + 1, 0, { x: mid.x, y: mid.y, in: [m3.x, m3.y], out: [m4.x, m4.y] });
    } else {
      anchors.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, in: null, out: null });
    }
    state.selected = { s, i: i + 1 };
    this.finalizeAnchorEdit("history.edit");
  }

  selectedAnchorRef() {
    const state = this.anchorState;
    if (!state?.selected) return null;
    const sp = state.subpaths[state.selected.s];
    const anchor = sp?.anchors[state.selected.i];
    if (!anchor) return null;
    return { sp, anchor, s: state.selected.s, i: state.selected.i };
  }

  smoothSelectedAnchor() {
    const ref = this.selectedAnchorRef();
    if (!ref) return;
    const { sp, anchor, i } = ref;
    const anchors = sp.anchors;
    const n = anchors.length;
    const prev = anchors[(i - 1 + n) % n] || anchor;
    const next = anchors[(i + 1) % n] || anchor;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const outLength = anchor.out
      ? Math.hypot(anchor.out[0] - anchor.x, anchor.out[1] - anchor.y) || 30
      : Math.hypot(next.x - anchor.x, next.y - anchor.y) / 3 || 30;
    const inLength = anchor.in
      ? Math.hypot(anchor.in[0] - anchor.x, anchor.in[1] - anchor.y) || 30
      : outLength;
    anchor.out = [anchor.x + ux * outLength, anchor.y + uy * outLength];
    anchor.in = [anchor.x - ux * inLength, anchor.y - uy * inLength];
    this.finalizeAnchorEdit("history.edit");
  }

  cornerSelectedAnchor() {
    const ref = this.selectedAnchorRef();
    if (!ref) return;
    ref.anchor.in = null;
    ref.anchor.out = null;
    this.finalizeAnchorEdit("history.edit");
  }

  deleteSelectedAnchor() {
    const ref = this.selectedAnchorRef();
    if (!ref) return;
    if (ref.sp.anchors.length <= 2) return;
    ref.sp.anchors.splice(ref.i, 1);
    if (this.anchorState) this.anchorState.selected = null;
    this.finalizeAnchorEdit("history.edit");
  }

  bindAnchorToolbar() {
    if (!this.anchorToolbar) return;
    const bind = (id, handler) => {
      const button = this.anchorToolbar.querySelector(`#${id}`);
      if (!button) return;
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        handler();
      });
    };
    bind("anchor-smooth", () => this.smoothSelectedAnchor());
    bind("anchor-corner", () => this.cornerSelectedAnchor());
    bind("anchor-delete", () => this.deleteSelectedAnchor());
  }
}
