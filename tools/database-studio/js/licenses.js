"use strict";

(function () {
  const button = document.getElementById("theme-toggle");
  if (!button) return;
  button.addEventListener("click", function () {
    if (window.USADTheme && typeof window.USADTheme.toggle === "function") {
      window.USADTheme.toggle();
      return;
    }
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("usad_theme", next);
    } catch (error) {
      /* ignore */
    }
  });
})();
