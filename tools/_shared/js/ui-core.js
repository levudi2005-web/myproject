// Core safe-DOM helpers and toasts shared by all studios.

import { iconSvg } from "./icons.js";

let translate = (key) => key;

export function setUiTranslator(fn) {
  translate = typeof fn === "function" ? fn : (key) => key;
}

export function getUiTranslator() {
  return translate;
}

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
    else if (key === "html") continue; // deliberately ignored: markup strings are never injected
    else if (key in element && !key.startsWith("data-") && !key.startsWith("aria-")) {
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
  if (!element) return element;
  while (element.firstChild) element.removeChild(element.firstChild);
  return element;
}

export function isTypingTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export function setButtonActive(button, active) {
  if (!button) return;
  button.classList.toggle("is-active", Boolean(active));
  if (button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", String(Boolean(active)));
}

let toastHost = null;

export function initUi({ toastContainer = null } = {}) {
  toastHost = toastContainer || document.getElementById("toast-container");
}

export function notify(message, options = {}) {
  const kind = options.kind || "info";
  const timeout = options.timeout === undefined ? 4200 : options.timeout;
  if (!toastHost || !toastHost.isConnected) toastHost = document.getElementById("toast-container");
  if (!toastHost) {
    if (typeof console !== "undefined") console.warn(`[notify:${kind}] ${message}`);
    return null;
  }
  const iconName = kind === "success" ? "success" : kind === "error" ? "error" : kind === "warning" ? "warning" : "info";
  const toast = el("div", { class: `toast toast-${kind}`, role: kind === "error" ? "alert" : "status", dataset: { kind } }, [
    iconSvg(iconName, 18),
    el("span", { class: "toast-message", text: message }),
    el(
      "button",
      { class: "toast-close", type: "button", "aria-label": translate("common.close"), on: { click: () => toast.remove() } },
      iconSvg("close", 14)
    )
  ]);
  toastHost.appendChild(toast);
  if (timeout > 0) {
    window.setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, timeout);
  }
  return toast;
}
