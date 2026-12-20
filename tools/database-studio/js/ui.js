// Small DOM/UI toolkit: safe element builder (textContent only), modal dialogs,
// toasts and context menus. No innerHTML/insertAdjacentHTML is used with data.

import { t } from "./i18n.js";

export function el(tag, props = {}, children = []) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") element.className = value;
    else if (key === "text") element.textContent = String(value);
    else if (key === "dataset") Object.assign(element.dataset, value);
    else if (key === "on") {
      for (const [eventName, handler] of Object.entries(value)) element.addEventListener(eventName, handler);
    } else if (key === "style" && typeof value === "object") Object.assign(element.style, value);
    else if (key === "html") continue; // forbidden on purpose
    else if (key in element && !(key.startsWith("data-") || key.startsWith("aria-"))) {
      try {
        element[key] = value;
      } catch {
        element.setAttribute(key, String(value));
      }
    } else {
      element.setAttribute(key, String(value));
    }
  }
  appendChildren(element, children);
  return element;
}

export function appendChildren(element, children) {
  if (children === undefined || children === null) return element;
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (Array.isArray(child)) appendChildren(element, child);
    else if (child instanceof Node) element.appendChild(child);
    else element.appendChild(document.createTextNode(String(child)));
  }
  return element;
}

export function clear(element) {
  if (!element) return;
  while (element.firstChild) element.removeChild(element.firstChild);
  return element;
}

const ICON_PATHS = {
  table: "M3 5h18v14H3zM3 10h18M9 10v9",
  relation: "M6 6h5v4H6zM13 14h5v4h-5zM11 8h3v8",
  relationAdd: "M6 6h5v4H6zM13 14h5v4h-5zM11 8h3v8M15.5 3v4M13.5 5h4",
  layout: "M3 4h7v6H3zM14 4h7v4h-7zM14 12h7v8h-7zM3 14h7v6H3zM10 7h4M17 8v4M10 17h4",
  undo: "M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12",
  redo: "M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12",
  zoomIn: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5M8 11h6M11 8v6",
  zoomOut: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM16 16l5 5M8 11h6",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  projects: "M3 7h7l2 2h9v10H3zM3 7V5h6l2 2",
  importFile: "M12 3v12M7 10l5 5 5-5M4 20h16",
  exportFile: "M12 15V3M7 8l5-5 5 5M4 20h16",
  check: "M4 12l5 5L20 6",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.5 9a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 2M12 17h.01",
  sidebar: "M3 4h18v16H3zM9 4v16",
  inspector: "M3 4h18v16H3zM15 4v16",
  sql: "M3 4h18v16H3zM7 9l2.5 2.5L7 14M12 14h5",
  play: "M7 4l12 8-12 8z",
  format: "M4 6h16M4 12h10M4 18h16M17 10l3 3-3 3",
  detect: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M12 8v8M8 12h8",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  chevron: "M6 9l6 6 6-6",
  warning: "M12 3 2 20h20L12 3ZM12 9v5M12 17h.01",
  error: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 8l8 8M16 8l-8 8",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 11v6M12 7h.01",
  success: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM7.5 12.5l3 3 6-6",
  copy: "M8 8h12v12H8zM4 16V4h12"
};

export function iconSvg(name, size = 18) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("ui-icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICON_PATHS[name] || ICON_PATHS.info);
  svg.appendChild(path);
  return svg;
}

let toastHost = null;

export function initUi({ toastContainer }) {
  toastHost = toastContainer;
}

export function notify(message, options = {}) {
  const kind = options.kind || "info";
  const timeout = options.timeout === undefined ? 4200 : options.timeout;
  if (!toastHost) {
    if (typeof console !== "undefined") console.warn(`[notify:${kind}] ${message}`);
    return null;
  }
  const toast = el(
    "div",
    { class: `toast toast-${kind}`, role: kind === "error" ? "alert" : "status", dataset: { kind } },
    [
      iconSvg(kind === "success" ? "success" : kind === "error" ? "error" : kind === "warning" ? "warning" : "info", 18),
      el("span", { class: "toast-message", text: message }),
      el(
        "button",
        {
          class: "toast-close",
          type: "button",
          "aria-label": t("common.close"),
          on: {
            click: () => {
              toast.remove();
            }
          }
        },
        iconSvg("close", 14)
      )
    ]
  );
  toastHost.appendChild(toast);
  if (timeout > 0) {
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, timeout);
  }
  return toast;
}

let modalRoot = null;

function ensureModalRoot() {
  if (!modalRoot || !modalRoot.isConnected) {
    modalRoot = document.getElementById("modal-root");
    if (!modalRoot) {
      modalRoot = el("div", { id: "modal-root" });
      document.body.appendChild(modalRoot);
    }
  }
  return modalRoot;
}

export function openModal({ title = "", content = [], actions = null, size = "medium", className = "", onMount = null }) {
  return new Promise((resolve) => {
    const root = ensureModalRoot();
    let settled = false;
    let overlay = null;
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
    };
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey);
      if (overlay) overlay.remove();
      resolve(value);
    };
    overlay = el("div", { class: "modal-overlay" });
    const footer = el("div", { class: "modal-footer" });
    const dialog = el("div", { class: `modal modal-${size} ${className}`.trim(), role: "dialog", "aria-modal": "true" }, [
      el("header", { class: "modal-header" }, [
        el("h2", { class: "modal-title", text: title }),
        el(
          "button",
          { class: "icon-button modal-close", type: "button", "aria-label": t("common.close"), on: { click: () => finish(null) } },
          iconSvg("close", 16)
        )
      ]),
      el("div", { class: "modal-body" }, content),
      footer
    ]);
    dialog.__finish = finish;
    overlay.appendChild(dialog);
    overlay.addEventListener("pointerdown", (event) => {
      if (event.target === overlay) finish(null);
    });

    const finalActions = actions && actions.length ? actions : [{ label: t("common.close"), value: null }];
    for (const action of finalActions) {
      const button = el("button", {
        class: `button ${action.kind === "primary" ? "button-primary" : action.kind === "danger" ? "button-danger" : "button-ghost"}`,
        type: "button",
        text: action.label,
        disabled: Boolean(action.disabled),
        dataset: action.testId ? { testid: action.testId } : {}
      });
      button.addEventListener("click", async () => {
        let result = action.value;
        if (typeof action.onClick === "function") {
          try {
            const maybe = await action.onClick(dialog, finish);
            if (maybe === false) return;
            if (maybe !== undefined) result = maybe;
          } catch (error) {
            notify(`${t("err.unknown")}: ${String(error?.message || error)}`, { kind: "error" });
            return;
          }
        }
        if (action.close !== false) finish(result);
      });
      footer.appendChild(button);
    }
    document.addEventListener("keydown", onKey);
    root.appendChild(overlay);
    if (typeof onMount === "function") {
      try {
        onMount(dialog);
      } catch {
        /* mount hooks must not break the dialog */
      }
    }
    const focusTarget = dialog.querySelector("input, select, textarea, .modal-footer .button-primary, .modal-footer .button");
    if (focusTarget) window.setTimeout(() => focusTarget.focus(), 30);
  });
}

export async function confirmDialog({ title, message, confirmLabel, cancelLabel, danger = false }) {
  const result = await openModal({
    title,
    size: "small",
    content: el("p", { class: "dialog-message", text: message }),
    actions: [
      { label: cancelLabel || t("common.cancel"), value: false },
      { label: confirmLabel || t("common.confirm"), value: true, kind: danger ? "danger" : "primary" }
    ]
  });
  return result === true;
}

export async function promptDialog({ title, label, value = "", placeholder = "", confirmLabel, maxLength = 120 }) {
  const input = el("input", { type: "text", value, placeholder, maxlength: maxLength, class: "text-input" });
  const result = await openModal({
    title,
    size: "small",
    content: el("label", { class: "field" }, [el("span", { class: "field-label", text: label }), input]),
    actions: [
      { label: t("common.cancel"), value: null },
      {
        label: confirmLabel || t("common.confirm"),
        kind: "primary",
        onClick: () => {
          const text = input.value.trim();
          return text ? text : false;
        }
      }
    ]
  });
  return result === null || result === undefined ? null : String(result);
}

let contextMenu = null;
let contextCleanup = null;

export function closeContextMenu() {
  if (contextCleanup) {
    contextCleanup();
    contextCleanup = null;
  }
  if (contextMenu) {
    contextMenu.remove();
    contextMenu = null;
  }
}

export function showContextMenu({ x, y, items }) {
  closeContextMenu();
  const menu = el("div", { class: "context-menu", role: "menu" });
  for (const item of items) {
    if (!item) continue;
    if (item.separator) {
      menu.appendChild(el("div", { class: "context-separator", role: "separator" }));
      continue;
    }
    const button = el("button", {
      class: `context-item${item.danger ? " is-danger" : ""}`,
      type: "button",
      role: "menuitem",
      disabled: Boolean(item.disabled),
      text: item.label
    });
    button.addEventListener("click", () => {
      closeContextMenu();
      if (typeof item.action === "function") item.action();
    });
    menu.appendChild(button);
  }
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  contextMenu = menu;
  const close = (event) => {
    if (event && event.type === "pointerdown" && menu.contains(event.target)) return;
    if (event && event.type === "keydown" && event.key !== "Escape") return;
    closeContextMenu();
  };
  const timer = window.setTimeout(() => {
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
  }, 0);
  contextCleanup = () => {
    window.clearTimeout(timer);
    document.removeEventListener("pointerdown", close, true);
    document.removeEventListener("keydown", close, true);
    window.removeEventListener("blur", close);
    window.removeEventListener("resize", close);
  };
}
