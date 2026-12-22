/* USaD Consent Center.
 * Remembers the visitor's choice in localStorage (essential storage), records
 * append-only history server-side at /api/consent and keeps optional
 * preference storage (language/theme) disabled unless "preferences" is
 * explicitly granted. No analytics or marketing category is deployed.
 */
(function () {
  "use strict";

  var POLICY_VERSION = "2026-12-21";
  var STORAGE_KEY = "usad_cookie_consent";
  var PREFERENCE_KEYS = ["usad_language", "usad_theme"];
  var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  var ui = { banner: null, modal: null };

  function isEnglish() {
    return document.documentElement.lang === "en";
  }

  function tr(vi, en) {
    return isEnglish() ? en : vi;
  }

  function parseRaw() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function persist(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      return false;
    }
  }

  function normalizeChoices(choices) {
    return {
      essential: true,
      preferences: Boolean(choices && choices.preferences === true),
      analytics: false,
      marketing: false
    };
  }

  function isValidState(raw) {
    return Boolean(
      raw &&
        raw.policyVersion === POLICY_VERSION &&
        UUID_PATTERN.test(String(raw.consentId || "")) &&
        raw.choices &&
        typeof raw.choices.preferences === "boolean" &&
        raw.choices.analytics !== true &&
        raw.choices.marketing !== true
    );
  }

  function readState() {
    var raw = parseRaw();
    return isValidState(raw) ? raw : null;
  }

  function preferencesAllowed() {
    var current = readState();
    return Boolean(current && current.choices && current.choices.preferences === true);
  }

  function createId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
      if (window.crypto && typeof window.crypto.getRandomValues === "function") {
        var bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        var hex = Array.prototype.map
          .call(bytes, function (value) {
            return value.toString(16).padStart(2, "0");
          })
          .join("");
        return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
      }
    } catch (error) {
      /* fall through */
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (char) {
      var random = (Math.random() * 16) | 0;
      var value = char === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    });
  }

  function clearPreferenceStorage() {
    PREFERENCE_KEYS.forEach(function (key) {
      try {
        localStorage.removeItem(key);
      } catch (error) {
        /* ignore */
      }
    });
  }

  function dispatchChange(state) {
    try {
      document.dispatchEvent(new CustomEvent("usad:consentchange", { detail: state }));
    } catch (error) {
      /* ignore */
    }
  }

  function syncToServer(state, source) {
    if (typeof window.fetch !== "function") return Promise.resolve(false);
    return window
      .fetch("/api/consent", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentId: state.consentId,
          policyVersion: state.policyVersion,
          choices: state.choices,
          source: source || state.source || "api"
        })
      })
      .then(function (response) {
        if (!response.ok) return false;
        return response
          .json()
          .catch(function () {
            return {};
          })
          .then(function (payload) {
            var record = payload && payload.record ? payload.record : null;
            var next = Object.assign({}, state, { synced: true });
            if (record && record.firstConsentedAt) next.firstConsentedAt = record.firstConsentedAt;
            if (record && record.lastChangedAt) next.updatedAt = record.lastChangedAt;
            var stored = parseRaw();
            if (stored && stored.consentId === next.consentId) persist(next);
            return true;
          });
      })
      .catch(function () {
        return false;
      });
  }

  function formatMoment(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    try {
      return date.toLocaleString(isEnglish() ? "en-GB" : "vi-VN");
    } catch (error) {
      return date.toISOString();
    }
  }

  function save(choices, source) {
    var previous = readState();
    var raw = parseRaw();
    var consentId = raw && UUID_PATTERN.test(String(raw.consentId || ""))
      ? raw.consentId
      : previous && UUID_PATTERN.test(String(previous.consentId || ""))
        ? previous.consentId
        : createId();
    var normalized = normalizeChoices(choices);
    var now = new Date().toISOString();
    var sameVersion = previous && previous.policyVersion === POLICY_VERSION;
    var next = {
      consentId: consentId,
      policyVersion: POLICY_VERSION,
      choices: normalized,
      firstConsentedAt: sameVersion && previous.firstConsentedAt ? previous.firstConsentedAt : now,
      updatedAt: now,
      source: source || "banner",
      synced: false
    };
    if (!normalized.preferences) clearPreferenceStorage();
    persist(next);
    dispatchChange(next);
    syncToServer(next, next.source);
    return next;
  }

  function bannerHtml() {
    return (
      '<div class="usad-consent-copy">' +
      "<strong>" +
      tr("USaD tôn trọng quyền riêng tư của bạn", "USaD respects your privacy") +
      "</strong>" +
      "<p>" +
      tr(
        "USaD chỉ dùng cookie thiết yếu để đăng nhập, bảo mật và ghi nhớ lựa chọn của bạn. Cookie tùy chọn (ghi nhớ giao diện) chỉ bật khi bạn đồng ý; hiện không có cookie phân tích hay tiếp thị. ",
        "USaD uses essential cookies for sign-in, security and remembering your choice. Optional preference cookies are enabled only with your consent; no analytics or marketing cookies are deployed. "
      ) +
      '<a href="cookies.html">' +
      tr("Chính sách Cookie", "Cookie policy") +
      "</a> · " +
      '<a href="privacy.html">' +
      tr("Quyền riêng tư", "Privacy") +
      "</a></p></div>" +
      '<div class="usad-consent-actions">' +
      '<button type="button" class="usad-consent-btn usad-consent-btn-primary" data-consent-action="all">' +
      tr("Chấp nhận tất cả", "Accept all") +
      "</button>" +
      '<button type="button" class="usad-consent-btn" data-consent-action="essential">' +
      tr("Chỉ Cookie thiết yếu", "Essential only") +
      "</button>" +
      '<button type="button" class="usad-consent-btn" data-consent-action="custom">' +
      tr("Tùy chỉnh", "Customise") +
      "</button>" +
      "</div>"
    );
  }

  function showBanner() {
    closeBanner();
    var banner = document.createElement("div");
    banner.className = "usad-consent-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", tr("Thông báo cookie", "Cookie notice"));
    banner.innerHTML = bannerHtml();
    banner.addEventListener("click", function (event) {
      var target = event.target.closest ? event.target.closest("[data-consent-action]") : null;
      if (!target) return;
      var action = target.getAttribute("data-consent-action");
      if (action === "all") {
        save({ preferences: true }, "banner");
        closeBanner();
      } else if (action === "essential") {
        save({ preferences: false }, "banner");
        closeBanner();
      } else if (action === "custom") {
        openPreferences();
      }
    });
    document.body.appendChild(banner);
    ui.banner = banner;
  }

  function closeBanner() {
    if (ui.banner && ui.banner.parentNode) ui.banner.parentNode.removeChild(ui.banner);
    ui.banner = null;
  }

  function modalHtml() {
    var current = readState();
    var preferencesChecked = Boolean(current && current.choices.preferences === true);
    var meta = "";
    if (current) {
      meta =
        '<p class="usad-consent-meta">' +
        tr("Mã đồng ý", "Consent ID") +
        ": <code>" +
        current.consentId +
        "</code> · " +
        tr("Phiên bản chính sách", "Policy version") +
        ": <code>" +
        current.policyVersion +
        "</code> · " +
        tr("Cập nhật", "Updated") +
        ": " +
        formatMoment(current.updatedAt) +
        "</p>";
    }
    return (
      '<div class="usad-consent-head">' +
      '<h2 id="usad-consent-title">' +
      tr("Trung tâm đồng ý Cookie", "Cookie consent centre") +
      "</h2>" +
      '<button type="button" class="usad-consent-close" data-consent-close aria-label="' +
      tr("Đóng", "Close") +
      '">×</button>' +
      "</div>" +
      "<p>" +
      tr(
        "Chọn mục đích bạn đồng ý. Cookie thiết yếu luôn hoạt động để phiên đăng nhập và bảo mật không bị gián đoạn. ",
        "Choose the purposes you consent to. Essential cookies always run so your session and security are never interrupted. "
      ) +
      '<a href="cookies.html">' +
      tr("Xem chi tiết Cookie", "Read the cookie policy") +
      "</a></p>" +
      '<ul class="usad-consent-categories">' +
      '<li class="usad-consent-category"><input type="checkbox" id="usad-consent-essential" checked disabled>' +
      "<div><strong>" +
      tr("Cookie thiết yếu", "Essential cookies") +
      "</strong><span>" +
      tr(
        "Phiên đăng nhập, xác thực, chống CSRF, luồng OAuth và ghi nhớ quyết định đồng ý.",
        "Sign-in session, authentication, CSRF defence, OAuth flow and remembering this consent decision."
      ) +
      "</span><em>" +
      tr("Luôn bật", "Always on") +
      "</em></div></li>" +
      '<li class="usad-consent-category"><input type="checkbox" id="usad-consent-preferences"' +
      (preferencesChecked ? " checked" : "") +
      ">" +
      '<label for="usad-consent-preferences"><strong>' +
      tr("Cookie tùy chọn ghi nhớ giao diện", "Optional preference storage") +
      "</strong><span>" +
      tr(
        "Ghi nhớ ngôn ngữ (usad_language) và chủ đề sáng/tối (usad_theme) trong trình duyệt. Nếu từ chối, giao diện vẫn dùng được nhưng không được ghi nhớ giữa các lần truy cập.",
        "Remembers your language (usad_language) and light/dark theme (usad_theme) in the browser. If declined, the interface still works but the choice is not remembered between visits."
      ) +
      "</span></label></li>" +
      '<li class="usad-consent-category"><input type="checkbox" disabled>' +
      "<div><strong>" +
      tr("Cookie phân tích", "Analytics cookies") +
      "</strong><span>" +
      tr(
        "Không triển khai trên USaD; không có công cụ theo dõi truy cập nào được tải.",
        "Not deployed on USaD; no traffic analytics or tracking tool is loaded."
      ) +
      "</span><em>" +
      tr("Chưa triển khai", "Not deployed") +
      "</em></div></li>" +
      '<li class="usad-consent-category"><input type="checkbox" disabled>' +
      "<div><strong>" +
      tr("Cookie tiếp thị", "Marketing cookies") +
      "</strong><span>" +
      tr(
        "Không triển khai trên USaD; không có quảng cáo hay chia sẻ dữ liệu cho mạng quảng cáo.",
        "Not deployed on USaD; no advertising or data sharing with ad networks."
      ) +
      "</span><em>" +
      tr("Chưa triển khai", "Not deployed") +
      "</em></div></li>" +
      "</ul>" +
      meta +
      '<div class="usad-consent-dialog-actions">' +
      '<button type="button" class="usad-consent-btn" data-consent-action="essential">' +
      tr("Chỉ thiết yếu", "Essential only") +
      "</button>" +
      '<button type="button" class="usad-consent-btn" data-consent-action="all">' +
      tr("Chấp nhận tất cả", "Accept all") +
      "</button>" +
      '<button type="button" class="usad-consent-btn usad-consent-btn-primary" data-consent-action="save">' +
      tr("Lưu lựa chọn", "Save choices") +
      "</button>" +
      "</div>"
    );
  }

  function closePreferences() {
    if (ui.modal && ui.modal.parentNode) ui.modal.parentNode.removeChild(ui.modal);
    ui.modal = null;
  }

  function openPreferences() {
    if (!document.body) return;
    closePreferences();
    var overlay = document.createElement("div");
    overlay.className = "usad-consent-overlay";
    var dialog = document.createElement("div");
    dialog.className = "usad-consent-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "usad-consent-title");
    dialog.innerHTML = modalHtml();
    overlay.appendChild(dialog);
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) {
        closePreferences();
        return;
      }
      if (event.target.closest && event.target.closest("[data-consent-close]")) {
        closePreferences();
        return;
      }
      var target = event.target.closest ? event.target.closest("[data-consent-action]") : null;
      if (!target) return;
      var action = target.getAttribute("data-consent-action");
      if (action === "all") {
        save({ preferences: true }, "preferences");
        closeBanner();
        closePreferences();
      } else if (action === "essential") {
        save({ preferences: false }, "preferences");
        closeBanner();
        closePreferences();
      } else if (action === "save") {
        var checkbox = dialog.querySelector("#usad-consent-preferences");
        save({ preferences: Boolean(checkbox && checkbox.checked) }, "preferences");
        closeBanner();
        closePreferences();
      }
    });
    document.body.appendChild(overlay);
    ui.modal = overlay;
    var firstButton = dialog.querySelector("button");
    if (firstButton) firstButton.focus();
  }

  function bindOpeners() {
    document.addEventListener("click", function (event) {
      var trigger = event.target.closest ? event.target.closest("[data-consent-open]") : null;
      if (!trigger) return;
      event.preventDefault();
      openPreferences();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && ui.modal) closePreferences();
    });
    document.addEventListener("usad:languagechange", function () {
      if (ui.banner) showBanner();
    });
  }

  function init() {
    bindOpeners();
    var current = readState();
    if (!current) {
      // No valid consent for the current policy version: optional preference
      // keys must not stay active before a fresh decision.
      clearPreferenceStorage();
      showBanner();
    } else if (current.synced !== true) {
      syncToServer(current, current.source || "restore");
    }
    if (window.location.hash === "#preferences") openPreferences();
  }

  window.USADConsent = {
    policyVersion: POLICY_VERSION,
    storageKey: STORAGE_KEY,
    readState: readState,
    preferencesAllowed: preferencesAllowed,
    save: save,
    openPreferences: openPreferences,
    closePreferences: closePreferences,
    showBanner: showBanner,
    syncCurrent: function () {
      var current = readState();
      if (!current) return Promise.resolve(false);
      return syncToServer(current, "session");
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
