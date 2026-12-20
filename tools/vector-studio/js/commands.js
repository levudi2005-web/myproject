// Editing commands for Vector Studio. Each command mutates the Fabric canvas and
// records a single history snapshot through controller.commit().

import { uid, clone } from "../../_shared/js/util.js";
import {
  getFabric,
  getPolygonClipping,
  snapshotCanvas,
  enlivenObjects,
  orderedSelection,
  applyLockState
} from "./engine/fabric-adapter.js";
import { OBJECT_EXTRA_PROPS } from "./model.js";
import {
  buildBooleanPath,
  flattenObjectToPath,
  simplifyObjectToPath,
  reverseObjectPath,
  closeObjectPath
} from "./engine/geometry.js";

export class CommandError extends Error {
  constructor(code) {
    super(code);
    this.name = "CommandError";
    this.code = code;
  }
}

const BOOLEAN_NAMES = { union: "Union", difference: "Subtract", intersection: "Intersect", xor: "Exclude" };

function activeSelectionObjects(canvas) {
  const active = canvas.getActiveObject();
  if (!active) return [];
  if (active.type === "activeSelection") return active.getObjects().filter(Boolean);
  return [active];
}

function topLevelObjects(canvas) {
  const active = canvas.getActiveObject();
  if (!active) return { active: null, objects: [], multi: false };
  if (active.type === "activeSelection") {
    return { active, objects: active.getObjects().filter(Boolean), multi: true };
  }
  return { active, objects: [active], multi: false };
}

function serializeObject(obj) {
  return JSON.parse(JSON.stringify(obj.toObject(OBJECT_EXTRA_PROPS)));
}

export function createCommands(controller) {
  const store = controller.store;
  const canvas = () => controller.canvas;
  const fabric = () => controller.fabric;

  async function addClones(objects, offset) {
    const serialized = objects.map((obj) => {
      const copy = serializeObject(obj);
      copy.id = uid("obj");
      copy.left = (Number(copy.left) || 0) + offset;
      copy.top = (Number(copy.top) || 0) + offset;
      return copy;
    });
    const clones = await enlivenObjects(serialized);
    for (const clone of clones) {
      clone.setCoords();
      canvas().add(clone);
    }
    if (clones.length === 1) canvas().setActiveObject(clones[0]);
    else if (clones.length > 1) {
      canvas().setActiveObject(new (fabric().ActiveSelection)(clones, { canvas: canvas() }));
    }
    canvas().requestRenderAll();
    return clones;
  }

  function commit(labelKey, options = {}) {
    controller.commit(labelKey, options);
  }

  function replaceWithPaths(objects, builder) {
    controller.exitAnchorEditing({ restore: false });
    const converted = [];
    for (const obj of objects) {
      const path = builder(obj);
      path.setCoords();
      const z = canvas().getObjects().indexOf(obj);
      canvas().remove(obj);
      canvas().add(path);
      if (z >= 0 && canvas().getObjects().indexOf(path) !== z) {
        canvas().moveTo(path, Math.min(z, canvas().getObjects().length - 1));
      }
      converted.push(path);
    }
    canvas().discardActiveObject();
    if (converted.length === 1) canvas().setActiveObject(converted[0]);
    else if (converted.length > 1) {
      canvas().setActiveObject(new (fabric().ActiveSelection)(converted, { canvas: canvas() }));
    }
    canvas().requestRenderAll();
    commit("history.edit");
    return converted;
  }

  return {
    deleteSelection() {
      const objects = activeSelectionObjects(canvas());
      if (!objects.length) return false;
      controller.exitAnchorEditing({ restore: false });
      for (const obj of objects) canvas().remove(obj);
      canvas().discardActiveObject();
      canvas().requestRenderAll();
      store.setSelection([]);
      commit("history.delete");
      return true;
    },

    async duplicateSelection(offset = 24) {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      controller.exitAnchorEditing({ restore: false });
      await addClones(objects, offset);
      commit("history.duplicate");
      return true;
    },

    copySelection() {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      controller.clipboard = objects.map((obj) => serializeObject(obj));
      return true;
    },

    async pasteClipboard(offset = 28) {
      if (!controller.clipboard || !controller.clipboard.length) return false;
      const serialized = controller.clipboard.map((entry) => {
        const copy = clone(entry);
        copy.id = uid("obj");
        copy.left = (Number(copy.left) || 0) + offset;
        copy.top = (Number(copy.top) || 0) + offset;
        return copy;
      });
      controller.clipboard = controller.clipboard.map((entry) => ({
        ...entry,
        left: (Number(entry.left) || 0) + offset,
        top: (Number(entry.top) || 0) + offset
      }));
      const clones = await enlivenObjects(serialized);
      if (!clones.length) return false;
      for (const obj of clones) {
        obj.setCoords();
        canvas().add(obj);
      }
      canvas().requestRenderAll();
      if (clones.length === 1) canvas().setActiveObject(clones[0]);
      else canvas().setActiveObject(new (fabric().ActiveSelection)(clones, { canvas: canvas() }));
      commit("history.paste");
      return true;
    },

    selectAll() {
      const objects = canvas()
        .getObjects()
        .filter((obj) => obj.selectable && obj.visible !== false && !obj.locked);
      if (!objects.length) return false;
      canvas().discardActiveObject();
      if (objects.length === 1) canvas().setActiveObject(objects[0]);
      else canvas().setActiveObject(new (fabric().ActiveSelection)(objects, { canvas: canvas() }));
      canvas().requestRenderAll();
      return true;
    },

    nudge(dx, dy) {
      const { active, objects, multi } = topLevelObjects(canvas());
      if (!active || !objects.length) return false;
      if (multi) {
        active.set({ left: (active.left || 0) + dx, top: (active.top || 0) + dy });
        active.setCoords();
      } else {
        for (const obj of objects) {
          obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
          obj.setCoords();
        }
      }
      canvas().requestRenderAll();
      commit("history.move", { mergeKey: "nudge" });
      return true;
    },

    groupSelection() {
      const { active, objects, multi } = topLevelObjects(canvas());
      if (!active || objects.length < 2) throw new CommandError("group_needs_two");
      const group = multi && typeof active.toGroup === "function" ? active.toGroup() : new (fabric().Group)(objects);
      group.id = uid("obj");
      group.name = "Group";
      group.locked = false;
      group.setCoords();
      canvas().setActiveObject(group);
      canvas().requestRenderAll();
      commit("history.edit");
      return group;
    },

    ungroupSelection() {
      const active = canvas().getActiveObject();
      if (!active || active.type !== "group") throw new CommandError("ungroup_needs_group");
      controller.exitAnchorEditing({ restore: false });
      canvas().discardActiveObject();
      let selection = null;
      try {
        selection = active.toActiveSelection();
      } catch {
        selection = null;
      }
      if (!selection) {
        const children = active.getObjects().slice();
        active._restoreObjectsState();
        canvas().remove(active);
        for (const child of children) {
          child.setCoords();
          canvas().add(child);
        }
      }
      canvas().discardActiveObject();
      canvas().requestRenderAll();
      commit("history.edit");
      return true;
    },

    bringToFront() {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      for (const obj of objects) canvas().bringToFront(obj);
      canvas().requestRenderAll();
      commit("history.order");
      return true;
    },

    sendToBack() {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      for (const obj of [...objects].reverse()) canvas().sendToBack(obj);
      canvas().requestRenderAll();
      commit("history.order");
      return true;
    },

    bringForward() {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      for (const obj of objects) canvas().bringForward(obj);
      canvas().requestRenderAll();
      commit("history.order");
      return true;
    },

    sendBackward() {
      const { objects } = topLevelObjects(canvas());
      if (!objects.length) return false;
      for (const obj of [...objects].reverse()) canvas().sendBackward(obj);
      canvas().requestRenderAll();
      commit("history.order");
      return true;
    },

    align(kind) {
      const all = canvas().getActiveObjects().filter(Boolean);
      if (!all.length) return false;
      let region;
      if (all.length === 1) {
        const artboard = store.currentArtboard();
        if (!artboard) return false;
        region = { left: artboard.x, top: artboard.y, right: artboard.x + artboard.w, bottom: artboard.y + artboard.h };
      } else {
        const rects = all.map((obj) => obj.getBoundingRect(true, true));
        region = {
          left: Math.min(...rects.map((r) => r.left)),
          top: Math.min(...rects.map((r) => r.top)),
          right: Math.max(...rects.map((r) => r.left + r.width)),
          bottom: Math.max(...rects.map((r) => r.top + r.height))
        };
      }
      for (const obj of all) {
        const b = obj.getBoundingRect(true, true);
        let dx = 0;
        let dy = 0;
        if (kind === "left") dx = region.left - b.left;
        else if (kind === "center") dx = (region.left + region.right) / 2 - (b.left + b.width / 2);
        else if (kind === "right") dx = region.right - (b.left + b.width);
        else if (kind === "top") dy = region.top - b.top;
        else if (kind === "middle") dy = (region.top + region.bottom) / 2 - (b.top + b.height / 2);
        else if (kind === "bottom") dy = region.bottom - (b.top + b.height);
        obj.set({ left: (obj.left || 0) + dx, top: (obj.top || 0) + dy });
        obj.setCoords();
      }
      const active = canvas().getActiveObject();
      if (active?.type === "activeSelection") active.setCoords();
      canvas().requestRenderAll();
      commit("history.edit");
      return true;
    },

    distribute(axis) {
      const all = canvas().getActiveObjects().filter(Boolean);
      if (all.length < 3) return false;
      const key = axis === "vertical" ? "top" : "left";
      const sizeKey = axis === "vertical" ? "height" : "width";
      const items = all
        .map((obj) => {
          const b = obj.getBoundingRect(true, true);
          return { obj, center: b[key] + b[sizeKey] / 2 };
        })
        .sort((a, b) => a.center - b.center);
      const first = items[0].center;
      const last = items[items.length - 1].center;
      const spacing = (last - first) / (items.length - 1);
      for (let i = 1; i < items.length - 1; i += 1) {
        const item = items[i];
        const delta = first + spacing * i - item.center;
        if (axis === "vertical") item.obj.set({ top: (item.obj.top || 0) + delta });
        else item.obj.set({ left: (item.obj.left || 0) + delta });
        item.obj.setCoords();
      }
      const active = canvas().getActiveObject();
      if (active?.type === "activeSelection") active.setCoords();
      canvas().requestRenderAll();
      commit("history.edit");
      return true;
    },

    async booleanOp(op) {
      const objects = orderedSelection(canvas(), [...store.selection]).filter((obj) => !obj.locked);
      if (objects.length < 2) throw new CommandError("boolean_needs_two");
      const polygonClipping = await getPolygonClipping();
      const result = buildBooleanPath(op, objects, {
        fabric: fabric(),
        polygonClipping,
        id: uid("obj"),
        name: BOOLEAN_NAMES[op] || "Boolean"
      });
      controller.exitAnchorEditing({ restore: false });
      for (const obj of objects) canvas().remove(obj);
      result.path.setCoords();
      canvas().add(result.path);
      canvas().requestRenderAll();
      canvas().setActiveObject(result.path);
      commit("history.edit");
      return result.path;
    },

    convertToPath() {
      const objects = topLevelObjects(canvas()).objects;
      if (!objects.length) throw new CommandError("convert_needs_selection");
      return replaceWithPaths(objects, (obj) =>
        flattenObjectToPath(obj, fabric(), { id: obj.id || uid("obj"), name: obj.name || "Path" })
      );
    },

    simplifyPaths(tolerance = 1.5) {
      const objects = topLevelObjects(canvas()).objects;
      if (!objects.length) throw new CommandError("path_needs_selection");
      return replaceWithPaths(objects, (obj) =>
        simplifyObjectToPath(obj, fabric(), tolerance, { id: obj.id || uid("obj"), name: obj.name || "Path" })
      );
    },

    reversePaths() {
      const objects = topLevelObjects(canvas()).objects;
      if (!objects.length) throw new CommandError("path_needs_selection");
      return replaceWithPaths(objects, (obj) =>
        reverseObjectPath(obj, fabric(), { id: obj.id || uid("obj"), name: obj.name || "Path" })
      );
    },

    closePaths() {
      const objects = topLevelObjects(canvas()).objects;
      if (!objects.length) throw new CommandError("path_needs_selection");
      return replaceWithPaths(objects, (obj) =>
        closeObjectPath(obj, fabric(), { id: obj.id || uid("obj"), name: obj.name || "Path" })
      );
    },

    applyMask() {
      const objects = orderedSelection(canvas(), [...store.selection]);
      if (objects.length < 2) throw new CommandError("mask_needs_two");
      const content = objects[0];
      const mask = objects[objects.length - 1];
      if (content === mask) throw new CommandError("mask_needs_two");
      controller.exitAnchorEditing({ restore: false });
      mask.set({ absolutePositioned: true });
      content.clipPath = mask;
      content.setCoords();
      canvas().remove(mask);
      canvas().discardActiveObject();
      canvas().requestRenderAll();
      canvas().setActiveObject(content);
      commit("history.edit");
      return content;
    },

    flip(axis) {
      const objects = activeSelectionObjects(canvas());
      if (!objects.length) return false;
      for (const obj of objects) {
        if (axis === "vertical") obj.set({ flipY: !obj.flipY });
        else obj.set({ flipX: !obj.flipX });
        obj.setCoords();
      }
      canvas().requestRenderAll();
      commit("history.edit");
      return true;
    },

    lockSelection(locked = true) {
      const objects = activeSelectionObjects(canvas());
      if (!objects.length) return false;
      for (const obj of objects) applyLockState(obj, locked);
      if (locked) canvas().discardActiveObject();
      canvas().requestRenderAll();
      commit("history.property");
      return true;
    }
  };
}
