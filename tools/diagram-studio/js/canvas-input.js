// Pointer, wheel, keyboard, drag-and-drop and context-menu interactions for the canvas.

import { isTypingTarget, showContextMenu } from "../../_shared/js/ui.js";
import { clone, normalizeRect, rectsIntersect } from "../../_shared/js/util.js";
import { selKey } from "./store.js";
import { getNode, getEdge } from "./model.js";
import { sideAnchor, snapTo, edgeGeometry, nearestSide } from "./geometry.js";
import { createNodeDefaults } from "./shapes.js";
import { screenToWorld } from "./viewport.js";

export function attachCanvasInteractions(controller, { store, t = (key) => key, onAction = null } = {}) {
  const { svg, area } = controller;
  const label = (key, fallback = "") => t(key) || fallback;
  let gesture = null;
  let spaceDown = false;
  let pasteCount = 0;
  const disposers = [];

  const bind = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    disposers.push(() => target.removeEventListener(type, handler, options));
  };

  const snapValue = (value) => {
    const step = Number(store.model.settings?.snap) || 0;
    return step > 0 ? snapTo(value, step) : value;
  };

  const nodeIdAtPoint = (clientX, clientY) => {
    const hit = document.elementFromPoint(clientX, clientY);
    const holder = hit?.closest?.("[data-node-id]");
    return holder ? holder.getAttribute("data-node-id") : null;
  };

  function addShapeAt(type, worldX, worldY) {
    const defaults = createNodeDefaults(type);
    const x = Math.round(snapValue(worldX - defaults.w / 2));
    const y = Math.round(snapValue(worldY - defaults.h / 2));
    const created = store.addNodeAt(type, x, y);
    if (created) controller.emit("created", created);
  }

  function startPan(event) {
    gesture = { type: "pan", sx: event.clientX, sy: event.clientY, view: { ...controller.view } };
    area.classList.add("is-panning");
    event.preventDefault();
  }

  function startNodePress(event, nodeEl) {
    const id = nodeEl.getAttribute("data-node-id");
    const key = selKey("node", id);
    if (event.shiftKey) {
      store.toggleSelection(key);
      return;
    }
    if (!store.selection.has(key)) store.setSelection([key]);
    const node = getNode(store.model, id);
    if (!node || node.locked) return;
    const items = store
      .selectedElements()
      .nodes.filter((n) => !n.locked)
      .map((n) => ({ id: n.id, x: n.x, y: n.y }));
    if (!items.length) return;
    gesture = {
      type: "drag",
      sx: event.clientX,
      sy: event.clientY,
      start: controller.screenToWorld(event.clientX, event.clientY),
      items,
      before: clone(store.model),
      moved: false
    };
  }

  function startResize(event, handleEl) {
    const id = handleEl.getAttribute("data-node-id");
    const node = getNode(store.model, id);
    if (!node || node.locked) return;
    gesture = {
      type: "resize",
      id,
      handle: handleEl.getAttribute("data-handle") || "se",
      sx: event.clientX,
      sy: event.clientY,
      start: controller.screenToWorld(event.clientX, event.clientY),
      box: { x: node.x, y: node.y, w: node.w, h: node.h },
      before: clone(store.model),
      moved: false
    };
  }

  function startConnect(event, connectEl) {
    const fromId = connectEl.getAttribute("data-node-id");
    const side = connectEl.getAttribute("data-connect") || "right";
    const from = getNode(store.model, fromId);
    if (!from) return;
    const anchor = sideAnchor(from, side);
    gesture = { type: "connect", fromId, side, anchor };
    controller.setPreviewPath(null);
  }

  function connectPreviewPoints(g, clientX, clientY, world) {
    const from = getNode(store.model, g.fromId);
    if (!from) return [g.anchor, world];
    const targetId = nodeIdAtPoint(clientX, clientY);
    if (targetId && targetId !== g.fromId) {
      const target = getNode(store.model, targetId);
      if (target) {
        const toSide = nearestSide(target, world);
        const geo = edgeGeometry({ routing: "straight", fromSide: g.side, toSide }, from, target);
        if (geo.points && geo.points.length >= 2) return geo.points;
        if (geo.start && geo.end) return [geo.start, geo.end];
      }
    }
    return [g.anchor, world];
  }

  function startWaypointDrag(event, handleEl) {
    const edgeId = handleEl.getAttribute("data-edge-id");
    const edge = getEdge(store.model, edgeId);
    if (!edge) return;
    const before = clone(store.model);
    let index;
    let added = false;
    if (handleEl.getAttribute("data-waypoint-new") === "1") {
      const world = controller.screenToWorld(event.clientX, event.clientY);
      const point = { x: Math.round(snapValue(world.x)), y: Math.round(snapValue(world.y)) };
      if (!Array.isArray(edge.waypoints)) edge.waypoints = [];
      edge.waypoints.push(point);
      index = edge.waypoints.length - 1;
      added = true;
      store.notifyModel();
    } else {
      index = Number.parseInt(handleEl.getAttribute("data-waypoint-index") || "", 10);
      if (!Array.isArray(edge.waypoints) || !Number.isInteger(index) || !edge.waypoints[index]) return;
    }
    gesture = { type: "waypoint", edgeId, index, before, moved: false, added };
    event.preventDefault();
  }

  function startMarquee(event) {
    const origin = controller.localPoint(event.clientX, event.clientY);
    gesture = {
      type: "marquee",
      origin,
      additive: event.shiftKey,
      base: event.shiftKey ? [...store.selection] : [],
      moved: false
    };
  }

  function onPointerDown(event) {
    if (event.button === 2) return;
    if (controller.editor) controller.closeEditor();
    if (event.button === 1 || spaceDown) {
      startPan(event);
      return;
    }
    const target = event.target;
    const connectEl = target.closest?.("[data-connect]");
    if (connectEl) {
      startConnect(event, connectEl);
      return;
    }
    const handleEl = target.closest?.("[data-handle]");
    if (handleEl) {
      startResize(event, handleEl);
      return;
    }
    const waypointEl = target.closest?.("[data-waypoint-index], [data-waypoint-new]");
    if (waypointEl) {
      startWaypointDrag(event, waypointEl);
      return;
    }
    const nodeEl = target.closest?.("[data-node-id]");
    if (nodeEl) {
      startNodePress(event, nodeEl);
      return;
    }
    const edgeEl = target.closest?.("[data-edge-id]");
    if (edgeEl) {
      const key = selKey("edge", edgeEl.getAttribute("data-edge-id"));
      if (event.shiftKey) store.toggleSelection(key);
      else store.setSelection([key]);
      return;
    }
    if (event.shiftKey && event.detail > 1) return;
    startMarquee(event);
  }
  function onPointerMove(event) {
    if (!gesture) return;
    if (gesture.type === "pan") {
      controller.setView({
        tx: gesture.view.tx + (event.clientX - gesture.sx),
        ty: gesture.view.ty + (event.clientY - gesture.sy),
        scale: gesture.view.scale
      });
      return;
    }
    if (gesture.type === "drag") {
      if (!gesture.moved && Math.abs(event.clientX - gesture.sx) < 3 && Math.abs(event.clientY - gesture.sy) < 3) return;
      gesture.moved = true;
      const world = controller.screenToWorld(event.clientX, event.clientY);
      const dx = world.x - gesture.start.x;
      const dy = world.y - gesture.start.y;
      for (const item of gesture.items) {
        const node = getNode(store.model, item.id);
        if (!node) continue;
        node.x = Math.round(snapValue(item.x + dx));
        node.y = Math.round(snapValue(item.y + dy));
      }
      store.notifyModel();
      return;
    }
    if (gesture.type === "resize") {
      const world = controller.screenToWorld(event.clientX, event.clientY);
      const dx = world.x - gesture.start.x;
      const dy = world.y - gesture.start.y;
      const b = gesture.box;
      const handle = gesture.handle;
      let left = b.x;
      let top = b.y;
      let right = b.x + b.w;
      let bottom = b.y + b.h;
      if (handle.includes("w")) left = snapValue(b.x + dx);
      if (handle.includes("e")) right = snapValue(b.x + b.w + dx);
      if (handle.includes("n")) top = snapValue(b.y + dy);
      if (handle.includes("s")) bottom = snapValue(b.y + b.h + dy);
      const MIN = 24;
      let x = left;
      let y = top;
      let w = right - left;
      let h = bottom - top;
      if (w < MIN) {
        w = MIN;
        if (handle.includes("w")) x = right - MIN;
      }
      if (h < MIN) {
        h = MIN;
        if (handle.includes("n")) y = bottom - MIN;
      }
      const node = getNode(store.model, gesture.id);
      if (!node) return;
      x = Math.round(x);
      y = Math.round(y);
      w = Math.round(w);
      h = Math.round(h);
      if (x === node.x && y === node.y && w === node.w && h === node.h) return;
      gesture.moved = true;
      node.x = x;
      node.y = y;
      node.w = w;
      node.h = h;
      store.notifyModel();
      return;
    }
    if (gesture.type === "connect") {
      const world = controller.screenToWorld(event.clientX, event.clientY);
      controller.setPreviewPath(connectPreviewPoints(gesture, event.clientX, event.clientY, world));
      return;
    }
    if (gesture.type === "waypoint") {
      const edge = getEdge(store.model, gesture.edgeId);
      if (!edge || !Array.isArray(edge.waypoints) || !edge.waypoints[gesture.index]) return;
      const world = controller.screenToWorld(event.clientX, event.clientY);
      gesture.moved = true;
      edge.waypoints[gesture.index] = {
        x: Math.round(snapValue(world.x)),
        y: Math.round(snapValue(world.y))
      };
      store.notifyModel();
      return;
    }
    if (gesture.type === "marquee") {
      const current = controller.localPoint(event.clientX, event.clientY);
      if (
        !gesture.moved &&
        Math.abs(current.x - gesture.origin.x) < 4 &&
        Math.abs(current.y - gesture.origin.y) < 4
      ) {
        return;
      }
      gesture.moved = true;
      const rect = normalizeRect(gesture.origin.x, gesture.origin.y, current.x, current.y);
      controller.setMarquee(rect);
      const tl = screenToWorld(controller.view, rect.x, rect.y);
      const br = screenToWorld(controller.view, rect.x + rect.w, rect.y + rect.h);
      const worldRect = { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
      const keys = new Set(gesture.base);
      for (const node of store.model.nodes) {
        if (rectsIntersect(node, worldRect)) keys.add(selKey("node", node.id));
      }
      store.setSelection([...keys]);
    }
  }

  function onPointerUp(event) {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    area.classList.remove("is-panning");
    if (g.type === "drag") {
      if (g.moved) store.commitSnapshot("history.move", g.before, { mergeKey: `move:${Date.now()}` });
    } else if (g.type === "resize") {
      if (g.moved) store.commitSnapshot("history.resize", g.before, { mergeKey: `resize:${Date.now()}` });
    } else if (g.type === "connect") {
      controller.setPreviewPath(null);
      const targetId = nodeIdAtPoint(event.clientX, event.clientY);
      if (targetId && targetId !== g.fromId) {
        const target = getNode(store.model, targetId);
        const world = controller.screenToWorld(event.clientX, event.clientY);
        if (target) {
          store.connect(g.fromId, targetId, {
            fromSide: g.side,
            toSide: nearestSide(target, world)
          });
        }
      }
    } else if (g.type === "waypoint") {
      if (g.moved || g.added) {
        store.commitSnapshot("history.route", g.before, { mergeKey: `route:${g.edgeId}:${Date.now()}` });
      }
    } else if (g.type === "marquee") {
      controller.setMarquee(null);
      if (!g.moved && !g.additive) store.clearSelection();
    }
  }

  function cancelGesture() {
    if (!gesture) return false;
    const g = gesture;
    gesture = null;
    area.classList.remove("is-panning");
    controller.setPreviewPath(null);
    controller.setMarquee(null);
    if ((g.type === "drag" || g.type === "resize") && g.moved) {
      store.model = g.before;
      store.notifyModel();
    } else if (g.type === "waypoint" && (g.moved || g.added)) {
      store.model = g.before;
      store.notifyModel();
    } else if (g.type === "marquee" && g.moved) {
      store.setSelection(g.base);
    } else if (g.type === "pan") {
      controller.setView(g.view);
    }
    return true;
  }
  function onWheel(event) {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      controller.zoomAtClient(factor, event.clientX, event.clientY);
    } else {
      controller.panBy(-event.deltaX, -event.deltaY);
    }
  }

  const minimapSvg = controller.minimapSvg;
  const minimapWrap = document.getElementById("minimap");
  let minimapDrag = false;
  const minimapPoint = (event) => {
    if (!minimapSvg) return null;
    const ctm = minimapSvg.getScreenCTM();
    if (!ctm) return null;
    const pt = minimapSvg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    return pt.matrixTransform(ctm.inverse());
  };
  if (minimapWrap && minimapSvg) {
    bind(minimapWrap, "pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const world = minimapPoint(event);
      if (!world) return;
      minimapDrag = true;
      controller.centerOn(world.x, world.y);
    });
    bind(minimapWrap, "pointermove", (event) => {
      if (!minimapDrag) return;
      const world = minimapPoint(event);
      if (world) controller.centerOn(world.x, world.y);
    });
    const stopDrag = () => {
      minimapDrag = false;
    };
    bind(minimapWrap, "pointerup", stopDrag);
    bind(minimapWrap, "pointercancel", stopDrag);
  }

  function onDoubleClick(event) {
    const target = event.target;
    if (target.closest?.(".resize-handle, .connect-handle")) return;
    const waypointEl = target.closest?.("[data-waypoint-index]");
    if (waypointEl) {
      const edgeId = waypointEl.getAttribute("data-edge-id");
      const index = Number.parseInt(waypointEl.getAttribute("data-waypoint-index") || "", 10);
      store.commit("history.route", (model) => {
        const edge = getEdge(model, edgeId);
        if (!edge || !Array.isArray(edge.waypoints) || !Number.isInteger(index)) return;
        edge.waypoints.splice(index, 1);
        if (!edge.waypoints.length) delete edge.waypoints;
      }, { mergeKey: `route:${edgeId}:${Date.now()}` });
      event.preventDefault();
      return;
    }
    const addEl = target.closest?.("[data-waypoint-new]");
    if (addEl) return;
    const nodeEl = target.closest?.("[data-node-id]");
    if (nodeEl) {
      controller.startLabelEdit("node", nodeEl.getAttribute("data-node-id"));
      return;
    }
    const edgeEl = target.closest?.("[data-edge-id]");
    if (edgeEl) {
      controller.startLabelEdit("edge", edgeEl.getAttribute("data-edge-id"));
      return;
    }
    const world = controller.screenToWorld(event.clientX, event.clientY);
    addShapeAt("rect", world.x, world.y);
  }

  function onDragOver(event) {
    const types = event.dataTransfer ? [...(event.dataTransfer.types || [])] : [];
    if (types.includes("application/x-usad-shape")) event.preventDefault();
  }

  function onDrop(event) {
    const type = event.dataTransfer?.getData("application/x-usad-shape");
    if (!type) return;
    event.preventDefault();
    const world = controller.screenToWorld(event.clientX, event.clientY);
    addShapeAt(type, world.x, world.y);
  }
  function bringToFront(nodeId) {
    store.commit("history.order", (model) => {
      const index = model.nodes.findIndex((node) => node.id === nodeId);
      if (index < 0 || index === model.nodes.length - 1) return;
      const [node] = model.nodes.splice(index, 1);
      model.nodes.push(node);
    });
  }

  function sendToBack(nodeId) {
    store.commit("history.order", (model) => {
      const index = model.nodes.findIndex((node) => node.id === nodeId);
      if (index <= 0) return;
      const [node] = model.nodes.splice(index, 1);
      model.nodes.unshift(node);
    });
  }

  function reverseEdge(edgeId) {
    store.commit("history.property", (model) => {
      const edge = model.edges.find((item) => item.id === edgeId);
      if (!edge) return;
      const from = edge.from;
      edge.from = edge.to;
      edge.to = from;
      const arrowStart = edge.arrowStart;
      edge.arrowStart = edge.arrowEnd;
      edge.arrowEnd = arrowStart;
    });
  }

  function onContextMenu(event) {
    event.preventDefault();
    if (gesture) cancelGesture();
    const target = event.target;
    if (target.closest?.(".resize-handle, .connect-handle")) return;
    const nodeEl = target.closest?.("[data-node-id]");
    const edgeEl = nodeEl ? null : target.closest?.("[data-edge-id]");
    const items = [];
    if (nodeEl) {
      const id = nodeEl.getAttribute("data-node-id");
      const key = selKey("node", id);
      if (!store.selection.has(key)) store.setSelection([key]);
      const node = getNode(store.model, id);
      if (!node) return;
      items.push(
        {
          label: label("menu.editLabel"),
          icon: "edit",
          testId: "menu-edit-label",
          action: () => controller.startLabelEdit("node", id)
        },
        { label: label("menu.duplicate"), icon: "duplicate", testId: "menu-duplicate", action: () => store.duplicateSelection() },
        {
          label: label(node.locked ? "menu.unlock" : "menu.lock"),
          icon: node.locked ? "unlock" : "lock",
          testId: "menu-lock",
          action: () => store.updateNode(id, { locked: !node.locked })
        },
        { separator: true },
        { label: label("menu.bringFront"), icon: "bringFront", testId: "menu-front", action: () => bringToFront(id) },
        { label: label("menu.sendBack"), icon: "sendBack", testId: "menu-back", action: () => sendToBack(id) },
        { separator: true },
        {
          label: label("menu.delete"),
          icon: "trash",
          danger: true,
          testId: "menu-delete",
          action: () => store.deleteSelection()
        }
      );
    } else if (edgeEl) {
      const id = edgeEl.getAttribute("data-edge-id");
      const key = selKey("edge", id);
      if (!store.selection.has(key)) store.setSelection([key]);
      items.push(
        { label: label("menu.editLabel"), icon: "edit", action: () => controller.startLabelEdit("edge", id) },
        {
          label: label("menu.addWaypoint"),
          icon: "plus",
          testId: "menu-add-waypoint",
          action: () => {
            const world = controller.screenToWorld(event.clientX, event.clientY);
            store.commit("history.route", (model) => {
              const edge = getEdge(model, id);
              if (!edge) return;
              if (!Array.isArray(edge.waypoints)) edge.waypoints = [];
              edge.waypoints.push({ x: Math.round(snapValue(world.x)), y: Math.round(snapValue(world.y)) });
            }, { mergeKey: `route:${id}:${Date.now()}` });
          }
        },
        { label: label("menu.reverse"), icon: "refresh", action: () => reverseEdge(id) },
        { separator: true },
        { label: label("menu.delete"), icon: "trash", danger: true, action: () => store.deleteSelection() }
      );
    } else {
      const gridOn = store.model.settings?.grid !== false;
      items.push(
        { label: label("menu.selectAll"), icon: "group", action: () => store.selectAll() },
        { label: label("menu.paste"), icon: "copy", disabled: !store.clipboard, action: () => store.pasteClipboard(28) },
        { separator: true },
        { label: label("menu.fit"), icon: "fit", action: () => controller.fit() },
        { label: label("menu.grid"), icon: "grid", action: () => store.updateSettings({ grid: !gridOn }) }
      );
    }
    showContextMenu(items, event.clientX, event.clientY);
  }
  function nudge(event) {
    const movable = store.selectedElements().nodes.filter((node) => !node.locked);
    if (!movable.length) return;
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    const before = clone(store.model);
    for (const item of movable) {
      const node = getNode(store.model, item.id);
      if (!node) continue;
      node.x += dx;
      node.y += dy;
    }
    store.notifyModel();
    store.commitSnapshot("history.move", before, { mergeKey: "nudge" });
  }

  function onKeyDown(event) {
    if (document.querySelector("#modal-root .modal-overlay")) return;
    if (isTypingTarget(event.target)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;
    if (key === " " && !mod) {
      spaceDown = true;
      area.classList.add("can-pan");
      event.preventDefault();
      return;
    }
    if (key === "Escape") {
      if (cancelGesture()) return;
      if (store.selection.size) store.clearSelection();
      return;
    }
    if (mod) {
      if (lower === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        onAction?.("history");
        return;
      }
      if (lower === "y") {
        event.preventDefault();
        store.redo();
        return;
      }
      if (lower === "a") {
        event.preventDefault();
        store.selectAll();
        return;
      }
      if (lower === "c") {
        event.preventDefault();
        if (store.copySelection()) pasteCount = 0;
        return;
      }
      if (lower === "v") {
        event.preventDefault();
        if (store.pasteClipboard(28 * (pasteCount + 1))) pasteCount = Math.min(pasteCount + 1, 9);
        return;
      }
      if (lower === "d") {
        event.preventDefault();
        store.duplicateSelection();
        return;
      }
      if (lower === "s") {
        event.preventDefault();
        onAction?.("save");
        return;
      }
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      event.preventDefault();
      store.deleteSelection();
      return;
    }
    if (key === "F2" || key === "Enter") {
      const { nodes, edges } = store.selectedElements();
      if (nodes.length + edges.length !== 1) return;
      event.preventDefault();
      if (nodes.length) controller.startLabelEdit("node", nodes[0].id);
      else controller.startLabelEdit("edge", edges[0].id);
      return;
    }
    if (key.startsWith("Arrow")) {
      nudge(event);
      return;
    }
    if (key === "+" || key === "=") {
      controller.zoomBy(1.15);
      return;
    }
    if (key === "-" || key === "_") {
      controller.zoomBy(1 / 1.15);
      return;
    }
    if (key === "0") {
      controller.resetZoom();
      return;
    }
    if (key === "1") {
      controller.fit();
      return;
    }
    if (key === "2") controller.fitSelection();
  }
  bind(svg, "pointerdown", onPointerDown);
  bind(window, "pointermove", onPointerMove);
  bind(window, "pointerup", onPointerUp);
  bind(window, "pointercancel", () => {
    cancelGesture();
  });
  bind(svg, "dblclick", onDoubleClick);
  bind(svg, "contextmenu", onContextMenu);
  bind(area, "wheel", onWheel, { passive: false });
  bind(area, "dragover", onDragOver);
  bind(area, "drop", onDrop);
  bind(window, "keydown", onKeyDown);
  bind(window, "keyup", (event) => {
    if (event.key === " ") {
      spaceDown = false;
      area.classList.remove("can-pan");
    }
  });
  bind(window, "blur", () => {
    spaceDown = false;
    area.classList.remove("can-pan");
    if (gesture && ["drag", "resize", "waypoint", "connect"].includes(gesture.type)) cancelGesture();
  });
  bind(window, "resize", () => controller.applyView());

  return {
    addShapeAt,
    cancelGesture,
    detach() {
      for (const dispose of disposers) dispose();
      disposers.length = 0;
    }
  };
}
