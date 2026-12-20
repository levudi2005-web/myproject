// Public UI entry point: re-exports core helpers, icons and the context menu,
// and implements modal dialogs (confirm/prompt).

import { el, notify, getUiTranslator } from "./ui-core.js";
import { iconSvg } from "./icons.js";

export { el, appendChildren, clear, isTypingTarget, setButtonActive, initUi, notify, setUiTranslator, getUiTranslator } from "./ui-core.js";
export { iconSvg, hasIcon, injectIcons } from "./icons.js";
export { showContextMenu, closeContextMenu } from "./ui-menu.js";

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
  const t = getUiTranslator();
  return new Promise((resolve) => {
    const root = ensureModalRoot();
    let settled = false;
    let overlay = null;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey);
      if (overlay) overlay.remove();
      resolve(value);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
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
            notify(`${t("common.error")}: ${String(error?.message || error)}`, { kind: "error" });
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
  const t = getUiTranslator();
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

export async function promptDialog({ title, label, value = "", placeholder = "", confirmLabel, maxLength = 160 }) {
  const t = getUiTranslator();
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
    ],
    onMount: (dialog) => {
      const field = dialog.querySelector("input");
      if (field) {
        field.focus();
        field.select();
      }
    }
  });
  return typeof result === "string" ? result : null;
}
