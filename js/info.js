"use strict";

const languageButtons = document.querySelectorAll("[data-language]");
const themeButtons = document.querySelectorAll("button[data-theme]");
const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;

function preferencesAllowed() {
  return Boolean(
    typeof window !== "undefined" &&
      window.USADConsent &&
      typeof window.USADConsent.preferencesAllowed === "function" &&
      window.USADConsent.preferencesAllowed()
  );
}

function savedPreference(key) {
  if (!preferencesAllowed()) return null;
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function setLanguage(language) {
  document.documentElement.lang = language;
  if (preferencesAllowed()) {
    try {
      localStorage.setItem("usad_language", language);
    } catch (error) {
      /* storage may be unavailable */
    }
  }
  languageButtons.forEach((button) => {
    const selected = button.dataset.language === language;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  const title = document.querySelector("title");
  if (title && title.dataset[language]) title.textContent = title.dataset[language];
  try {
    document.dispatchEvent(new CustomEvent("usad:languagechange", { detail: { language } }));
  } catch (error) {
    /* CustomEvent is optional in very old browsers */
  }
}

function setTheme(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  if (themeManager) {
    themeManager.apply(nextTheme, { persist: true });
    return;
  }
  document.documentElement.dataset.theme = nextTheme;
  if (preferencesAllowed()) {
    try {
      localStorage.setItem("usad_theme", nextTheme);
    } catch (error) {
      /* storage may be unavailable */
    }
  }
  themeButtons.forEach((button) => {
    const selected = button.dataset.theme === nextTheme;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

languageButtons.forEach((button) => {
  button.addEventListener("click", () => setLanguage(button.dataset.language));
});

if (!themeManager) {
  themeButtons.forEach((button) => {
    button.addEventListener("click", () => setTheme(button.dataset.theme));
  });
}

if (document.body.hasAttribute("data-dismiss-on-outside-click")) {
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (
      event.target.closest(
        ".info-content, .site-footer, .usad-consent-banner, .usad-consent-overlay, a, button, input, select, textarea, [role='button']"
      )
    ) {
      return;
    }

    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.assign("index.html");
    }
  });
}

setLanguage(savedPreference("usad_language") === "en" ? "en" : "vi");
setTheme(savedPreference("usad_theme") === "dark" ? "dark" : "light");
