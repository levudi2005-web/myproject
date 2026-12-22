/* USaD shared footer behaviour: automatic copyright year, verified HTTPS
 * indicator, current-language label and copy-to-clipboard for the owner's
 * contact details. Footer markup itself is static on every public page.
 */
(function () {
  "use strict";

  var CONTACT = {
    phone: "0829893181",
    email: "levudi2005@gmail.com",
    website: "https://usad.duckdns.org"
  };

  function isEnglish() {
    return document.documentElement.lang === "en";
  }

  function updateYear() {
    var year = String(new Date().getFullYear());
    document.querySelectorAll("[data-footer-year]").forEach(function (element) {
      element.textContent = year;
    });
  }

  function updateSecureBadge() {
    var secure = window.location.protocol === "https:" && window.isSecureContext !== false;
    document.querySelectorAll("[data-footer-secure]").forEach(function (badge) {
      badge.hidden = !secure;
    });
  }

  function updateLanguageLabel() {
    var label = document.querySelector("[data-footer-language]");
    if (!label) return;
    label.textContent = isEnglish() ? "English" : "Tiếng Việt";
    label.setAttribute("lang", isEnglish() ? "en" : "vi");
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return fallbackCopy(text);
        }
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var copied = document.execCommand("copy");
      document.body.removeChild(area);
      return copied;
    } catch (error) {
      return false;
    }
  }

  function copyContact(button) {
    var feedback = document.querySelector("[data-footer-copy-feedback]");
    var text =
      (isEnglish() ? "Phone" : "Điện thoại") +
      ": " +
      CONTACT.phone +
      "\n" +
      (isEnglish() ? "Email" : "Email") +
      ": " +
      CONTACT.email +
      "\n" +
      (isEnglish() ? "Website" : "Website") +
      ": " +
      CONTACT.website;
    copyText(text).then(function (ok) {
      if (!feedback) return;
      feedback.dataset.kind = ok ? "success" : "error";
      feedback.textContent = ok
        ? isEnglish()
          ? "Contact details copied."
          : "Đã sao chép thông tin liên hệ."
        : isEnglish()
          ? "Unable to copy automatically. Please copy the details manually."
          : "Không thể sao chép tự động. Vui lòng sao chép thủ công.";
      if (ok) {
        window.setTimeout(function () {
          if (feedback.dataset.kind === "success") {
            feedback.textContent = "";
            delete feedback.dataset.kind;
          }
        }, 3200);
      }
      if (button) button.blur();
    });
  }

  function init() {
    updateYear();
    updateSecureBadge();
    updateLanguageLabel();
    document.querySelectorAll("[data-footer-copy]").forEach(function (button) {
      button.addEventListener("click", function () {
        copyContact(button);
      });
    });
    document.addEventListener("usad:languagechange", updateLanguageLabel);
    if (typeof window.MutationObserver === "function") {
      new MutationObserver(updateLanguageLabel).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["lang"]
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
