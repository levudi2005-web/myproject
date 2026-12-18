"use strict";

const i18n = {
  vi: {
    cards: [
      ["Nhật ký Mây", "Ghi điều đã học, điều đã làm và tâm trạng."],
      ["Bảo mật & dữ liệu", "Ưu tiên lưu trữ dữ liệu trong trình duyệt."],
      ["Điều khoản", "Phạm vi và cách sử dụng giao diện demo."],
      ["Liên hệ", "levudi2005@gmail.com"]
    ],
    tabs: ["Giới thiệu", "Nhật ký Mây", "Quyền riêng tư", "Điều khoản"],
    light: "Sáng",
    dark: "Tối",
    contact: "Liên hệ",
    pages: {
      journal: {
        kicker: "NHẬT KÝ MÂY",
        title: "Viết ngắn. <span>Nhìn rõ.</span> Tiếp tục.",
        lead: "Mỗi ngày ghi điều đã học, điều đã làm và tâm trạng hiện tại.",
        primary: "Mở Nhật ký"
      },
      privacy: {
        kicker: "QUYỀN RIÊNG TƯ",
        title: "Dữ liệu nằm <span>trên thiết bị</span>.",
        lead: "Phiên bản demo ưu tiên lưu nhật ký và tùy chọn trong trình duyệt.",
        primary: "Quản lý cookie"
      },
      terms: {
        kicker: "ĐIỀU KHOẢN",
        title: "Sử dụng <span>rõ ràng</span>, minh bạch.",
        lead: "Giao diện demo không xác thực tài khoản thật hoặc gửi dữ liệu đăng nhập.",
        primary: "Quay lại đăng nhập"
      },
      contact: {
        kicker: "LIÊN HỆ",
        title: "Gửi yêu cầu <span>trực tiếp</span>.",
        lead: "Liên hệ USaD để yêu cầu xem, sửa hoặc xóa dữ liệu.",
        primary: "Gửi email"
      }
    },
    defaultPage: {
      kicker: "GIỚI THIỆU USaD",
      title: "Một nơi để <span>học hỏi</span>, sáng tạo và phát triển.",
      lead: "USaD là không gian gọn gàng để ghi lại điều đã học, thử ý tưởng mới và theo dõi tiến trình mỗi ngày.",
      primary: "Bắt đầu với USaD"
    },
    cookieTitle: "Cookie và phiên làm việc",
    cookieLead: "Trang dùng lưu trữ cần thiết để ghi nhớ ngôn ngữ, giao diện và lựa chọn đồng ý.",
    essential: "Chỉ cần thiết",
    accept: "Chấp nhận",
    privacyAction: "Cookie & phiên",
    cookieTitle: "Cookie và phiên làm việc",
    cookieLead: "Trang dùng lưu trữ cần thiết để ghi nhớ ngôn ngữ, giao diện và lựa chọn đồng ý."
  },
  en: {
    cards: [
      ["May's Journal", "Record what you learned, did and how you feel."],
      ["Privacy & data", "Prefer storing data in your browser."],
      ["Terms", "Scope and use of the demo interface."],
      ["Contact", "levudi2005@gmail.com"]
    ],
    light: "Light",
    dark: "Dark",
    contact: "Contact",
    pages: {
      journal: {
        kicker: "MAY'S JOURNAL",
        title: "Write briefly. <span>See clearly.</span> Keep going.",
        lead: "Each day, record what you learned, what you did and your mood.",
        primary: "Open journal"
      },
      privacy: {
        kicker: "PRIVACY",
        title: "Data stays <span>on your device</span>.",
        lead: "The demo prioritizes browser storage and does not send journal entries to a server.",
        primary: "Manage cookies"
      },
      terms: {
        kicker: "TERMS",
        title: "Use with <span>clear boundaries</span>.",
        lead: "This demo does not authenticate real accounts or send sign-in data to a server.",
        primary: "Back to sign in"
      },
      contact: {
        kicker: "CONTACT",
        title: "Send a request <span>directly</span>.",
        lead: "Contact USaD to view, correct or delete data.",
        primary: "Send email"
      }
    },
    defaultPage: {
      kicker: "ABOUT USaD",
      title: "A place to <span>learn</span>, create and grow.",
      lead: "USaD is a simple space to record what you learned, try new ideas and follow your progress each day.",
      primary: "Start with USaD"
    },
    cookieTitle: "Cookies and session",
    cookieLead: "This page uses essential storage to remember language, appearance and consent choice.",
    essential: "Essential only",
    accept: "Accept",
    privacyAction: "Cookies & session",
    cookieTitle: "Cookies and session",
    cookieLead: "This page uses essential storage to remember language, appearance and consent choice."
  }
};

const languageVi = document.querySelector("#language-vi");
const languageEn = document.querySelector("#language-en");
const themeLight = document.querySelector("#theme-light");
const themeDark = document.querySelector("#theme-dark");
const cookieBanner = document.querySelector("#cookie-banner");
const cardTitle = document.querySelector("#page-title");
const cardLead = document.querySelector("#page-lead");
const cardKicker = document.querySelector("#page-kicker");
const primaryAction = document.querySelector("#primary-action");
const infoCards = document.querySelectorAll(".info-card");

function renderPage(name) {
  const language = document.documentElement.lang === "en" ? "en" : "vi";
  const page = name ? i18n[language].pages[name] : i18n[language].defaultPage;
  if (!page) return;

  cardKicker.textContent = page.kicker;
  cardTitle.innerHTML = page.title;
  cardLead.textContent = page.lead;
  primaryAction.textContent = page.primary;

  if (name === "privacy") {
    primaryAction.removeAttribute("href");
    primaryAction.type = "button";
  } else if (name === "terms") {
    primaryAction.href = "auth.html";
  } else if (name === "contact") {
    primaryAction.href = "mailto:levudi2005@gmail.com";
  } else {
    primaryAction.href = "auth.html";
  }

  infoCards.forEach((card) => card.classList.toggle("is-active", card.dataset.page === name));
}

function applyLanguage(language) {
  document.documentElement.lang = language;
  localStorage.setItem("usad_language", language);
  languageVi.classList.toggle("is-selected", language === "vi");
  languageVi.setAttribute("aria-pressed", String(language === "vi"));
  languageEn.classList.toggle("is-selected", language === "en");
  languageEn.setAttribute("aria-pressed", String(language === "en"));

  themeLight.querySelector("span").textContent = i18n[language].light;
  themeDark.querySelector("span").textContent = i18n[language].dark;
  document.querySelector("#cookie-banner strong").textContent = i18n[language].cookieTitle;
  document.querySelector("#cookie-banner p").textContent = i18n[language].cookieLead;
  document.querySelector("#reject-cookies").textContent = i18n[language].essential;
  document.querySelector("#accept-cookies").textContent = i18n[language].accept;
  document.querySelector("#cookie-banner strong").textContent = i18n[language].cookieTitle;
  document.querySelector("#cookie-banner p").textContent = i18n[language].cookieLead;
  document.querySelector("#open-cookie").textContent = i18n[language].privacyAction;
  document.querySelector("#privacy-action").textContent = i18n[language].privacyAction;
  document.querySelector(".site-links a").textContent = i18n[language].contact;
  document.querySelectorAll(".info-card").forEach((card, index) => {
    card.querySelector("strong").textContent = i18n[language].cards[index][0];
    card.querySelector("p").textContent = i18n[language].cards[index][1];
  });

  const active = document.querySelector(".info-card.is-active");
  renderPage(active?.dataset.page);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("usad_theme", theme);
  themeLight.classList.toggle("is-selected", theme === "light");
  themeLight.setAttribute("aria-pressed", String(theme === "light"));
  themeDark.classList.toggle("is-selected", theme === "dark");
  themeDark.setAttribute("aria-pressed", String(theme === "dark"));
}

languageVi.addEventListener("click", () => applyLanguage("vi"));
languageEn.addEventListener("click", () => applyLanguage("en"));
themeLight.addEventListener("click", () => setTheme("light"));
themeDark.addEventListener("click", () => setTheme("dark"));

infoCards.forEach((card) => {
  card.addEventListener("click", () => renderPage(card.dataset.page));
});

document.querySelector("#privacy-action").addEventListener("click", () => cookieBanner.hidden = false);
document.querySelector("#open-cookie").addEventListener("click", () => cookieBanner.hidden = false);

function setConsent(mode) {
  localStorage.setItem("usad_consent", JSON.stringify({
    mode,
    acceptedAt: new Date().toISOString(),
    noticeVersion: "2026-01"
  }));
  sessionStorage.setItem("usad_session", "active");
  cookieBanner.hidden = true;
}

document.querySelector("#accept-cookies").addEventListener("click", () => setConsent("all"));
document.querySelector("#reject-cookies").addEventListener("click", () => setConsent("essential"));

setTheme(localStorage.getItem("usad_theme") === "dark" ? "dark" : "light");
applyLanguage(localStorage.getItem("usad_language") === "en" ? "en" : "vi");
renderPage(null);

if (!localStorage.getItem("usad_consent")) {
  cookieBanner.hidden = false;
} else {
  sessionStorage.setItem("usad_session", "active");
}
