"use strict";

const translations = {
  vi: {
    kicker: "Nền tảng thiết kế đa năng",
    title: "Chào mừng đến với",
    description: "Một nền tảng mạnh mẽ để vẽ sơ đồ, mô hình hóa dữ liệu và trực quan hóa thông tin một cách chuyên nghiệp — tất cả trong một không gian làm việc an toàn, đồng bộ.",
    start: "Đăng nhập để bắt đầu",
    features: "Xem tính năng",
    toolsTitle: "Các công cụ chính",
    toolsSubtitle: "Đăng nhập để sử dụng đầy đủ các công cụ và tính năng",
    light: "Sáng",
    dark: "Tối",
    documentTitle: "USaD — Nền tảng thiết kế đa năng"
  },
  en: {
    kicker: "All-in-one design platform",
    title: "Welcome to",
    description: "A powerful platform for drawing diagrams, modeling data and visualizing information professionally — all inside one secure, synchronized workspace.",
    start: "Sign in to get started",
    features: "Explore features",
    toolsTitle: "Our main tools",
    toolsSubtitle: "Sign in to access all tools and features",
    light: "Light",
    dark: "Dark",
    documentTitle: "USaD — All-in-one design platform"
  }
};

const languageVi = document.querySelector("#language-vi");
const languageEn = document.querySelector("#language-en");
const themeLight = document.querySelector("#theme-light");
const themeDark = document.querySelector("#theme-dark");
const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;
const currentLanguage = () => (document.documentElement.lang === "en" ? "en" : "vi");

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

function setText(id, value) {
  const element = document.getElementById(id);
  if (element && typeof value === "string") element.textContent = value;
}

function applyLanguage(language) {
  const copy = translations[language] || translations.vi;
  document.documentElement.lang = language;
  if (preferencesAllowed()) {
    try {
      localStorage.setItem("usad_language", language);
    } catch (error) {
      /* storage may be unavailable */
    }
  }
  document.title = copy.documentTitle;

  if (languageVi) {
    languageVi.classList.toggle("is-selected", language === "vi");
    languageVi.setAttribute("aria-pressed", String(language === "vi"));
  }
  if (languageEn) {
    languageEn.classList.toggle("is-selected", language === "en");
    languageEn.setAttribute("aria-pressed", String(language === "en"));
  }

  document.querySelectorAll("[data-vi][data-en]").forEach((element) => {
    const value = language === "en" ? element.dataset.en : element.dataset.vi;
    if (typeof value === "string" && value) element.textContent = value;
  });

  setText("hero-kicker", copy.kicker);
  const title = document.querySelector("#hero-title");
  if (title) {
    title.innerHTML = `${copy.title}<br><span class="u-gradient-text">USaD</span>`;
  }
  setText("hero-description", copy.description);
  setText("start-label", copy.start);
  setText("features-link", copy.features);
  setText("tools-title", copy.toolsTitle);
  setText("tools-subtitle", copy.toolsSubtitle);
  if (themeLight && themeLight.querySelector("span")) themeLight.querySelector("span").textContent = copy.light;
  if (themeDark && themeDark.querySelector("span")) themeDark.querySelector("span").textContent = copy.dark;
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
  if (themeLight) {
    themeLight.classList.toggle("is-selected", nextTheme === "light");
    themeLight.setAttribute("aria-pressed", String(nextTheme === "light"));
  }
  if (themeDark) {
    themeDark.classList.toggle("is-selected", nextTheme === "dark");
    themeDark.setAttribute("aria-pressed", String(nextTheme === "dark"));
  }
}

if (languageVi) languageVi.addEventListener("click", () => applyLanguage("vi"));
if (languageEn) languageEn.addEventListener("click", () => applyLanguage("en"));
if (!themeManager) {
  if (themeLight) themeLight.addEventListener("click", () => setTheme("light"));
  if (themeDark) themeDark.addEventListener("click", () => setTheme("dark"));
}

applyLanguage(savedPreference("usad_language") === "en" ? "en" : "vi");
setTheme(savedPreference("usad_theme") === "dark" ? "dark" : "light");
