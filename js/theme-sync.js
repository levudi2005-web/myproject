/* USaD shared light/dark theme bootstrap.
 * Loaded synchronously in <head> on every page so the saved theme is applied
 * before first paint (no flash), kept in sync across tabs via the storage
 * event, and shared with the Studios through the same "usad_theme" key.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "usad_theme";
  var CONSENT_KEY = "usad_cookie_consent";
  var POLICY_VERSION = "2026-12-21";
  var THEME_COLORS = { light: "#2877f5", dark: "#060c19" };

  function normalize(theme) {
    return theme === "dark" ? "dark" : "light";
  }

  // Optional preference storage stays off until the visitor grants the
  // "preferences" category in the USaD Consent Center (default deny).
  function preferencesAllowed() {
    try {
      var raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      return Boolean(
        parsed &&
          parsed.policyVersion === POLICY_VERSION &&
          parsed.choices &&
          parsed.choices.preferences === true &&
          parsed.choices.analytics !== true &&
          parsed.choices.marketing !== true
      );
    } catch (error) {
      return false;
    }
  }

  function readSaved() {
    if (!preferencesAllowed()) return "light";
    try {
      return normalize(localStorage.getItem(STORAGE_KEY));
    } catch (error) {
      return "light";
    }
  }

  function updateMeta(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
  }

  function syncButtons(theme) {
    var buttons = document.querySelectorAll("button[data-theme]");
    for (var index = 0; index < buttons.length; index += 1) {
      var button = buttons[index];
      var selected = button.getAttribute("data-theme") === theme;
      if (button.classList) button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", selected ? "true" : "false");
    }
  }

  function apply(theme, options) {
    var next = normalize(theme);
    var persist = !options || options.persist !== false;
    document.documentElement.dataset.theme = next;
    if (persist && preferencesAllowed()) {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch (error) {
        /* storage may be unavailable (private mode) */
      }
    }
    updateMeta(next);
    syncButtons(next);
    try {
      document.dispatchEvent(new CustomEvent("usad:themechange", { detail: { theme: next } }));
    } catch (error) {
      /* CustomEvent is optional in very old browsers */
    }
    return next;
  }

  function get() {
    return normalize(document.documentElement.dataset.theme || readSaved());
  }

  function bindButtons() {
    var buttons = document.querySelectorAll("button[data-theme]");
    for (var index = 0; index < buttons.length; index += 1) {
      var button = buttons[index];
      if (button.dataset.themeSyncBound === "1" || button.dataset.themeBound === "1") continue;
      button.dataset.themeSyncBound = "1";
      button.addEventListener("click", function (event) {
        var target = event.currentTarget || this;
        apply(target.getAttribute("data-theme"), { persist: true });
      });
    }
  }

  function init() {
    apply(readSaved(), { persist: false });
    bindButtons();
  }

  window.USADTheme = {
    storageKey: STORAGE_KEY,
    get: get,
    apply: apply,
    preferencesAllowed: preferencesAllowed,
    toggle: function () {
      return apply(get() === "dark" ? "light" : "dark", { persist: true });
    },
    init: init
  };

  // Apply immediately (we are loaded in <head>, before the body is parsed).
  apply(readSaved(), { persist: false });

  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY && event.newValue && preferencesAllowed()) {
      apply(event.newValue, { persist: false });
    }
  });

  document.addEventListener("usad:consentchange", function (event) {
    var choices = event && event.detail && event.detail.choices;
    if (choices && choices.preferences === true) apply(readSaved(), { persist: false });
    else apply("light", { persist: false });
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
