// Context menu overlay used by the studios.

import { el, notify } from "./ui-core.js";
import { iconSvg } from "./icons.js";

let contextMenu = null;

export function closeContextMenu() {
  if (contextMenu) {
    contextMenu.remove();
    contextMenu = null;
  }
}

export function showContextMenu(items, x, y) {
  closeContextMenu();
  const menu = el("div", { class: "context-menu", role: "menu" });
  for (const item of items) {
    if (!item || item.separator) {
      menu.appendChild(el("div", { class: "context-separator", role: "separator" }));
      continue;
    }
    const button = el(
      "button",
      {
        class: `context-item${item.danger ? " is-danger" : ""}`,
        type: "button",
        role: "menuitem",
        disabled: Boolean(item.disabled),
        dataset: item.testId ? { testid: item.testId } : {}
      },
      [
        item.icon ? iconSvg(item.icon, 15) : el("span", { class: "context-icon-space" }),
        el("span", { class: "context-label", text: item.label }),
        item.shortcut ? el("span", { class: "context-shortcut", text: item.shortcut }) : null
      ]
    );
    button.addEventListener("click", () => {
      closeContextMenu();
      try {
        item.action?.();
      } catch (error) {
        notify(String(error?.message || error), { kind: "error" });
      }
    });
    menu.appendChild(button);
  }
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.min(window.innerWidth - rect.width - 8, Math.max(8, x));
  const top = Math.min(window.innerHeight - rect.height - 8, Math.max(8, y));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  contextMenu = menu;

  const onDown = (event) => {
    if (menu.contains(event.target)) return;
    closeContextMenu();
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      closeContextMenu();
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    }
  };
  window.setTimeout(() => {
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
  }, 0);
  return menu;
}

