"use strict";

const languageButtons = document.querySelectorAll("[data-language]");
const themeButtons = document.querySelectorAll("button[data-theme]");
const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;

function setLanguage(language) {
  document.documentElement.lang = language;
  localStorage.setItem("usad_language", language);
  languageButtons.forEach((button) => {
    const selected = button.dataset.language === language;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  const title = document.querySelector("title");
  if (title && title.dataset[language]) title.textContent = title.dataset[language];
}

function setTheme(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  if (themeManager) {
    themeManager.apply(nextTheme, { persist: true });
    return;
  }
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem("usad_theme", nextTheme);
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
    if (event.target.closest(".info-content, a, button, input, select, textarea, [role='button']")) return;

    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.assign("index.html");
    }
  });
}

setLanguage(localStorage.getItem("usad_language") === "en" ? "en" : "vi");
setTheme(localStorage.getItem("usad_theme") === "dark" ? "dark" : "light");
