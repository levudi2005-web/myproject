// i18n runtime: dictionaries loaded from i18n-vi.js / i18n-en.js.

import vi from "./i18n-vi.js";
import en from "./i18n-en.js";

const DICTIONARIES = { vi, en };
const listeners = new Set();
let current = "vi";

function preferencesAllowed() {
  try {
    const raw = localStorage.getItem("usad_cookie_consent");
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(
      parsed &&
        parsed.policyVersion === "2026-12-21" &&
        parsed.choices &&
        parsed.choices.preferences === true &&
        parsed.choices.analytics !== true &&
        parsed.choices.marketing !== true
    );
  } catch {
    return false;
  }
}

export function getLanguage() {
  return current;
}

export function hasKey(key, dict = current) {
  return Boolean(DICTIONARIES[dict] && Object.prototype.hasOwnProperty.call(DICTIONARIES[dict], key));
}

export function t(key, params = null) {
  const dict = DICTIONARIES[current] || vi;
  let value = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : vi[key];
  if (value === undefined) {
    if (typeof console !== "undefined") console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (!params) return value;
  return String(value).replace(/\{(\w+)\}/g, (match, name) => {
    const replacement = params[name];
    return replacement === undefined || replacement === null ? match : String(replacement);
  });
}

export function messageFor(code, params = {}, fallbackPrefix = "diag") {
  for (const prefix of ["issue", "warn", "diag", fallbackPrefix]) {
    const key = `${prefix}.${code}`;
    if (hasKey(key)) return t(key, params);
  }
  return t(`${fallbackPrefix}.${code}`, params);
}

export function applyI18n(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.getAttribute("data-i18n"));
  });
  root.querySelectorAll("[data-i18n-title]").forEach((element) => {
    element.setAttribute("title", t(element.getAttribute("data-i18n-title")));
  });
  root.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", t(element.getAttribute("data-i18n-aria")));
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute("placeholder", t(element.getAttribute("data-i18n-placeholder")));
  });
  const title = document.querySelector("title[data-i18n]");
  if (title) document.title = t(title.getAttribute("data-i18n"));
}

export function setLanguage(language, { persist = true } = {}) {
  current = language === "en" ? "en" : "vi";
  document.documentElement.lang = current;
  if (persist && preferencesAllowed()) {
    try {
      localStorage.setItem("usad_language", current);
    } catch {
      /* storage may be unavailable */
    }
  }
  document.querySelectorAll("[data-language]").forEach((button) => {
    const selected = button.getAttribute("data-language") === current;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  applyI18n(document);
  for (const listener of listeners) {
    try {
      listener(current);
    } catch {
      /* listeners must not break language switching */
    }
  }
}

export function initI18n() {
  let saved = "vi";
  if (preferencesAllowed()) {
    try {
      saved = localStorage.getItem("usad_language") === "en" ? "en" : "vi";
    } catch {
      saved = "vi";
    }
  }
  current = saved;
  document.documentElement.lang = current;
  applyI18n(document);
  return current;
}

export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
