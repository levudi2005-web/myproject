"use strict";

(function () {
  const root = document.documentElement;
  try {
    root.dataset.theme = localStorage.getItem("usad_theme") === "dark" ? "dark" : "light";
  } catch (error) {
    root.dataset.theme = "light";
  }
  const button = document.getElementById("theme-toggle");
  if (button) {
    button.addEventListener("click", function () {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try {
        localStorage.setItem("usad_theme", next);
      } catch (error) {
        /* ignore */
      }
    });
  }
})();
