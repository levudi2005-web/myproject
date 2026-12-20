// Light/Dark theme handling compatible with the rest of USaD (localStorage usad_theme).

const listeners = new Set();
let current = "light";

export function getTheme() {
  return current;
}

export function applyTheme(theme, { persist = true } = {}) {
  current = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = current;
  if (persist) {
    try {
      localStorage.setItem("usad_theme", current);
    } catch {
      /* ignore */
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
      /* ignore */
    }
  }
}

export function initTheme() {
  let saved = "light";
  try {
    saved = localStorage.getItem("usad_theme") === "dark" ? "dark" : "light";
  } catch {
    saved = "light";
  }
  applyTheme(saved, { persist: false });
  document.querySelectorAll("button[data-theme]").forEach((button) => {
    button.addEventListener("click", () => applyTheme(button.getAttribute("data-theme")));
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "usad_theme" && event.newValue) applyTheme(event.newValue, { persist: false });
  });
  return current;
}

export function onThemeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
