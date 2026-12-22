// Light/Dark theme handling shared by all USaD studios (localStorage usad_theme).

const listeners = new Set();
let current = "light";

// Optional preference storage is only written when the visitor granted the
// "preferences" category in the USaD Consent Center (same-origin localStorage).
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

export function getTheme() {
  return current;
}

export function applyTheme(theme, { persist = true } = {}) {
  current = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = current;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", current === "dark" ? "#060c19" : "#2877f5");
  if (persist && preferencesAllowed()) {
    try {
      localStorage.setItem("usad_theme", current);
    } catch {
      /* storage may be unavailable */
    }
  }
  document.querySelectorAll("button[data-theme]").forEach((button) => {
    const selected = button.getAttribute("data-theme") === current;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  for (const listener of listeners) {
    try {
      listener(current);
    } catch {
      /* listeners must never break theming */
    }
  }
}

export function toggleTheme() {
  applyTheme(current === "dark" ? "light" : "dark");
}

export function initTheme() {
  let saved = "light";
  if (preferencesAllowed()) {
    try {
      saved = localStorage.getItem("usad_theme") === "dark" ? "dark" : "light";
    } catch {
      saved = "light";
    }
  }
  applyTheme(saved, { persist: false });
  document.querySelectorAll("button[data-theme]").forEach((button) => {
    if (button.dataset.themeBound === "1" || button.dataset.themeSyncBound === "1") return;
    button.dataset.themeBound = "1";
    button.addEventListener("click", () => applyTheme(button.getAttribute("data-theme")));
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "usad_theme" && event.newValue && preferencesAllowed()) {
      applyTheme(event.newValue, { persist: false });
    }
  });
  return current;
}

export function onThemeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
