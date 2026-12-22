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
      const raw = localStorage.getItem("usad_cookie_consent");
      const consent = raw ? JSON.parse(raw) : null;
      const allowed = Boolean(
        consent &&
          consent.policyVersion === "2026-12-21" &&
          consent.choices &&
          consent.choices.preferences === true
      );
      if (allowed) localStorage.setItem("usad_theme", next);
    } catch (error) {
      /* ignore */
    }
  });
})();
