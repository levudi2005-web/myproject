// i18n runtime shared by the USaD studios. Each studio passes its own dictionaries.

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

export function createI18n({ vi, en, defaultLanguage = "vi", storageKey = "usad_language" }) {
  const dictionaries = { vi, en };
  const listeners = new Set();
  let current = defaultLanguage === "en" ? "en" : "vi";

  function hasKey(key, dict = current) {
    return Boolean(dictionaries[dict] && Object.prototype.hasOwnProperty.call(dictionaries[dict], key));
  }

  function t(key, params = null) {
    const dict = dictionaries[current] || vi;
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

  function messageFor(code, params = {}, fallbackPrefix = "err") {
    for (const prefix of ["msg", "err", fallbackPrefix]) {
      const key = `${prefix}.${code}`;
      if (hasKey(key)) return t(key, params);
    }
    return t(`${fallbackPrefix}.${code}`, params);
  }

  function applyI18n(root = document) {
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

  function setLanguage(language, { persist = true } = {}) {
    current = language === "en" ? "en" : "vi";
    document.documentElement.lang = current;
    if (persist && preferencesAllowed()) {
      try {
        localStorage.setItem(storageKey, current);
      } catch {
        /* ignore */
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
        /* listener errors must not break the UI */
      }
    }
  }

  function initI18n() {
    let saved = defaultLanguage;
    if (preferencesAllowed()) {
      try {
        saved = localStorage.getItem(storageKey) === "en" ? "en" : "vi";
      } catch {
        saved = defaultLanguage;
      }
    }
    current = saved;
    document.documentElement.lang = current;
    applyI18n(document);
    document.querySelectorAll("[data-language]").forEach((button) => {
      if (button.dataset.languageBound === "1") return;
      button.dataset.languageBound = "1";
      button.addEventListener("click", () => setLanguage(button.getAttribute("data-language")));
    });
    window.addEventListener("storage", (event) => {
      if (event.key === storageKey && event.newValue) setLanguage(event.newValue, { persist: false });
    });
    return current;
  }

  function onLanguageChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getLanguage() {
    return current;
  }

  return { t, messageFor, hasKey, applyI18n, setLanguage, initI18n, onLanguageChange, getLanguage, dictionaries };
}
