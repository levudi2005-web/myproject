// Layers panel: reflects the Fabric object stack (top-first) with rename,
// visibility, locking, reorder, delete and multi-selection.

import { el, clear, iconSvg } from "../../_shared/js/ui.js";
import { applyLockState } from "./engine/fabric-adapter.js";
import { t } from "./i18n.js";

const TYPE_GLYPH = { rect: "▭", ellipse: "◯", circle: "◯", triangle: "△", polygon: "⬠", path: "✎", "i-text": "T", textbox: "T", text: "T", image: "▣", group: "▤", line: "╱" };

export function createLayersPanel({ listEl, searchEl, store, controller, commands }) {
  let renamingId = null;

  function canvasObjects() {
    if (!controller.canvas) return [];
    return controller.canvas.getObjects().slice().reverse();
  }

  function selectObject(obj, additive) {
    const current = new Set(store.selection);
    if (additive) {
      if (current.has(obj.id)) current.delete(obj.id);
      else current.add(obj.id);
    } else {
      current.clear();
      current.add(obj.id);
    }
    controller.applySelectionByIds([...current]);
    store.setSelection([...current]);
  }

  function commit(labelKey) {
    controller.commit(labelKey);
  }

  function renameObject(obj, value) {
    const name = String(value || "").trim().slice(0, 200);
    if (!name) return;
    obj.name = name;
    controller.canvas.requestRenderAll();
    commit("history.rename");
  }

  function rowFor(obj) {
    const selected = store.selection.has(obj.id);
    const hidden = obj.visible === false;
    const locked = Boolean(obj.locked);
    const row = el("div", {
      class: `layer-row${selected ? " is-selected" : ""}${hidden ? " is-hidden" : ""}`,
      dataset: { objId: obj.id || "", testid: "layer-row" }
    });
    row.appendChild(el("span", { class: "layer-type", text: TYPE_GLYPH[obj.type] || "◆" }));
    if (renamingId === obj.id) {
      const input = el("input", { class: "text-input layer-name-input", type: "text", value: obj.name || "" });
      const finish = (save) => {
        if (renamingId !== obj.id) return;
        renamingId = null;
        if (save && input.value.trim()) renameObject(obj, input.value);
        else refresh();
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(false);
        }
        event.stopPropagation();
      });
      input.addEventListener("blur", () => finish(true));
      row.appendChild(input);
      setTimeout(() => {
        input.focus();
        input.select();
      }, 20);
    } else {
      const name = el("span", { class: "layer-name", text: obj.name || t("inspector.noSelection"), title: obj.name || "" });
      name.addEventListener("dblclick", (event) => {
        event.stopPropagation();
        renamingId = obj.id;
        refresh();
      });
      row.appendChild(name);
    }
    const stop = (event) => event.stopPropagation();
    const eye = el(
      "button",
      {
        type: "button",
        class: "layer-btn",
        title: hidden ? t("layers.show") : t("layers.hide"),
        dataset: { action: "toggle-visible", testid: "layer-visibility" },
        on: {
          click: (event) => {
            stop(event);
            obj.set({ visible: hidden });
            controller.canvas.requestRenderAll();
            commit("history.property");
            refresh();
          }
        }
      },
      iconSvg(hidden ? "eyeOff" : "eye", 13)
    );
    const lock = el(
      "button",
      {
        type: "button",
        class: "layer-btn",
        title: locked ? t("layers.unlock") : t("layers.lock"),
        dataset: { action: "toggle-lock", testid: "layer-lock" },
        on: {
          click: (event) => {
            stop(event);
            applyLockState(obj, !locked);
            controller.canvas.requestRenderAll();
            commit("history.property");
            refresh();
          }
        }
      },
      iconSvg(locked ? "lock" : "unlock", 13)
    );
    const up = el("button", {
      type: "button",
      class: "layer-btn",
      title: t("layers.moveUp"),
      text: "↑",
      dataset: { action: "layer-up" },
      on: {
        click: (event) => {
          stop(event);
          controller.canvas.bringForward(obj);
          controller.canvas.requestRenderAll();
          commit("history.order");
          refresh();
        }
      }
    });
    const down = el("button", {
      type: "button",
      class: "layer-btn",
      title: t("layers.moveDown"),
      text: "↓",
      dataset: { action: "layer-down" },
      on: {
        click: (event) => {
          stop(event);
          controller.canvas.sendBackward(obj);
          controller.canvas.requestRenderAll();
          commit("history.order");
          refresh();
        }
      }
    });
    row.append(eye, lock, up, down);
    row.addEventListener("click", (event) => {
      if (event.target && event.target.closest && event.target.closest("button, input")) return;
      selectObject(obj, event.ctrlKey || event.metaKey || event.shiftKey);
    });
    return row;
  }

  function refresh() {
    if (!listEl) return;
    const query = (searchEl?.value || "").trim().toLowerCase();
    const objects = canvasObjects().filter((obj) => !query || String(obj.name || "").toLowerCase().includes(query));
    clear(listEl);
    if (!objects.length) {
      listEl.appendChild(el("p", { class: "inspector-empty", text: query ? t("layers.searchEmpty") : t("layers.empty") }));
      return;
    }
    for (const obj of objects) listEl.appendChild(rowFor(obj));
  }

  if (searchEl) searchEl.addEventListener("input", refresh);
  return { refresh };
}
