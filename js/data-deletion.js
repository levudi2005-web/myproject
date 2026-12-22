"use strict";

/* USaD personal data deletion centre (data-deletion.html).
 * Uses the real authenticated endpoints:
 *   GET    /api/auth/session
 *   GET    /api/auth/linked-accounts
 *   DELETE /api/auth/oauth/{provider}/link
 *   GET    /api/account/deletion-requests
 *   POST   /api/account/deletion-requests
 */
(function () {
  var apiBase = "/api";
  var panel = document.getElementById("deletion-panel");
  var loginPrompt = document.getElementById("deletion-login-prompt");
  var sessionStatus = document.getElementById("deletion-session-status");
  var linkedList = document.getElementById("deletion-linked-list");
  var linkedFeedback = document.getElementById("deletion-linked-feedback");
  var form = document.getElementById("deletion-request-form");
  var submitButton = document.getElementById("deletion-submit");
  var requestFeedback = document.getElementById("deletion-request-feedback");
  var requestList = document.getElementById("deletion-request-list");
  var listFeedback = document.getElementById("deletion-list-feedback");

  var state = { user: null, providers: [], requests: [] };

  function isEnglish() {
    return document.documentElement.lang === "en";
  }

  function tr(vi, en) {
    return isEnglish() ? en : vi;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDate(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    try {
      return date.toLocaleString(isEnglish() ? "en-GB" : "vi-VN");
    } catch (error) {
      return date.toISOString();
    }
  }

  async function api(path, options) {
    var settings = options || {};
    var init = {
      method: settings.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {}
    };
    if (settings.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(settings.body);
    }
    try {
      var response = await fetch(apiBase + path, init);
      var payload = null;
      try {
        payload = await response.json();
      } catch (error) {
        payload = null;
      }
      return { ok: response.ok, status: response.status, payload: payload };
    } catch (error) {
      return { ok: false, status: 0, payload: null };
    }
  }

  function setFeedback(element, kind, message) {
    if (!element) return;
    element.dataset.kind = kind || "";
    element.textContent = message || "";
  }

  var scopeLabels = {
    account: function () {
      return tr("Xóa tài khoản và toàn bộ dữ liệu cá nhân", "Delete account and all personal data");
    },
    personal_data: function () {
      return tr("Xóa dữ liệu cá nhân (vô hiệu hóa tài khoản)", "Delete personal data (account disabled)");
    },
    oauth_data: function () {
      return tr("Xóa dữ liệu OAuth đã lưu", "Erase stored OAuth data");
    }
  };

  function statusLabel(status) {
    if (status === "pending") return tr("Đang chờ xử lý", "Pending review");
    if (status === "processing") return tr("Đang xử lý", "Processing");
    if (status === "completed") return tr("Đã hoàn tất", "Completed");
    if (status === "rejected") return tr("Bị từ chối", "Rejected");
    return status;
  }

  function renderLinkedAccounts() {
    if (!linkedList) return;
    if (!state.providers.length) {
      linkedList.innerHTML =
        "<li>" +
        escapeHtml(tr("Không có nhà cung cấp OAuth nào được cấu hình.", "No OAuth providers are configured.")) +
        "</li>";
      return;
    }
    linkedList.innerHTML = state.providers
      .map(function (provider) {
        var details = provider.linked
          ? [
              provider.providerEmail || null,
              provider.providerUsername ? "@" + provider.providerUsername : null,
              tr("Liên kết lúc", "Linked") + ": " + formatDate(provider.linkedAt)
            ]
              .filter(Boolean)
              .join(" · ")
          : tr("Chưa liên kết", "Not linked");
        var action = "";
        if (provider.linked) {
          if (provider.canUnlink) {
            action =
              '<button type="button" class="usad-consent-btn" data-unlink-provider="' +
              escapeHtml(provider.id) +
              '">' +
              escapeHtml(tr("Hủy liên kết", "Unlink")) +
              "</button>";
          } else {
            action =
              '<span class="deletion-provider-note">' +
              escapeHtml(
                tr(
                  "Không thể hủy vì đây là phương thức đăng nhập cuối cùng.",
                  "Cannot unlink: this is your last sign-in method."
                )
              ) +
              "</span>";
          }
        } else if (!provider.enabled) {
          action =
            '<span class="deletion-provider-note">' +
            escapeHtml(tr("Chưa cấu hình trên máy chủ", "Not configured on the server")) +
            "</span>";
        }
        return (
          '<li class="deletion-provider-item"><div><strong>' +
          escapeHtml(provider.label || provider.id) +
          "</strong><span>" +
          escapeHtml(details) +
          "</span></div>" +
          action +
          "</li>"
        );
      })
      .join("");
  }

  function renderRequests() {
    if (!requestList) return;
    if (!state.requests.length) {
      requestList.innerHTML =
        "<li>" + escapeHtml(tr("Chưa có yêu cầu nào.", "No requests yet.")) + "</li>";
      return;
    }
    requestList.innerHTML = state.requests
      .map(function (request) {
        var label = (scopeLabels[request.scope] || function () { return request.scope; })();
        var detail = statusLabel(request.status) + " · " + formatDate(request.requestedAt);
        if (request.resolutionNote) detail += " · " + request.resolutionNote;
        return (
          '<li class="deletion-request-item"><strong>#' +
          escapeHtml(request.requestId) +
          " · " +
          escapeHtml(label) +
          "</strong><span>" +
          escapeHtml(detail) +
          "</span></li>"
        );
      })
      .join("");
  }

  async function loadLinkedAccounts() {
    var result = await api("/auth/linked-accounts");
    if (result.ok && result.payload && Array.isArray(result.payload.providers)) {
      state.providers = result.payload.providers;
      renderLinkedAccounts();
    } else if (result.status === 401) {
      showSignedOut();
    }
  }

  async function loadRequests() {
    var result = await api("/account/deletion-requests");
    if (result.ok && result.payload && Array.isArray(result.payload.requests)) {
      state.requests = result.payload.requests;
      renderRequests();
      setFeedback(listFeedback, "info", "");
    } else if (result.status === 401) {
      showSignedOut();
    } else {
      setFeedback(
        listFeedback,
        "error",
        tr("Không thể tải danh sách yêu cầu.", "Unable to load requests.")
      );
    }
  }

  function showSignedOut() {
    state.user = null;
    if (panel) panel.hidden = true;
    if (loginPrompt) loginPrompt.hidden = false;
  }

  async function unlinkProvider(providerId) {
    var provider = state.providers.find(function (item) {
      return item.id === providerId;
    });
    var label = provider ? provider.label : providerId;
    var confirmed = window.confirm(
      tr("Hủy liên kết " + label + " khỏi tài khoản USaD?", "Unlink " + label + " from your USaD account?")
    );
    if (!confirmed) return;
    setFeedback(linkedFeedback, "info", tr("Đang hủy liên kết...", "Unlinking..."));
    var result = await api("/auth/oauth/" + encodeURIComponent(providerId) + "/link", {
      method: "DELETE"
    });
    if (result.ok && result.payload && Array.isArray(result.payload.providers)) {
      state.providers = result.payload.providers;
      renderLinkedAccounts();
      setFeedback(linkedFeedback, "success", tr("Đã hủy liên kết " + label + ".", label + " unlinked."));
      await loadRequests();
      return;
    }
    if (result.status === 401) {
      showSignedOut();
      return;
    }
    var code = result.payload && result.payload.error;
    var message =
      code === "oauth_last_method"
        ? tr(
            "Không thể hủy liên kết phương thức đăng nhập cuối cùng. Hãy đặt mật khẩu hoặc liên kết nhà cung cấp khác trước.",
            "You cannot unlink your last sign-in method. Set a password or link another provider first."
          )
        : (result.payload && result.payload.message) ||
          tr("Không thể hủy liên kết. Vui lòng thử lại.", "Unable to unlink. Please try again.");
    setFeedback(linkedFeedback, "error", message);
  }

  if (linkedList) {
    linkedList.addEventListener("click", function (event) {
      var button = event.target.closest ? event.target.closest("[data-unlink-provider]") : null;
      if (!button) return;
      unlinkProvider(button.getAttribute("data-unlink-provider"));
    });
  }


  if (form) {
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var scopeField = document.getElementById("deletion-scope");
      var confirmField = document.getElementById("deletion-confirm-username");
      var noteField = document.getElementById("deletion-note");
      var scope = scopeField ? scopeField.value : "";
      var confirmUsername = confirmField ? confirmField.value.trim() : "";
      var note = noteField ? noteField.value.trim() : "";
      if (!confirmUsername) {
        setFeedback(
          requestFeedback,
          "error",
          tr("Vui lòng nhập đúng tên đăng nhập để xác nhận.", "Type your exact username to confirm.")
        );
        if (confirmField) confirmField.focus();
        return;
      }
      if (submitButton) submitButton.disabled = true;
      setFeedback(requestFeedback, "info", tr("Đang gửi yêu cầu...", "Submitting request..."));
      var result = await api("/account/deletion-requests", {
        method: "POST",
        body: { scope: scope, confirmUsername: confirmUsername, note: note }
      });
      if (submitButton) submitButton.disabled = false;
      if (result.ok && result.payload && result.payload.request) {
        var request = result.payload.request;
        if (request.status === "completed") {
          setFeedback(
            requestFeedback,
            "success",
            tr(
              "Đã xóa dữ liệu OAuth và hủy mọi liên kết nhà cung cấp.",
              "OAuth data and all provider links have been erased."
            )
          );
          await loadLinkedAccounts();
        } else {
          setFeedback(
            requestFeedback,
            "success",
            tr(
              "Đã gửi yêu cầu #" + request.requestId + ". Quản trị viên sẽ xem xét và xử lý.",
              "Request #" + request.requestId + " submitted. An administrator will review and process it."
            )
          );
        }
        form.reset();
        await loadRequests();
        return;
      }
      if (result.status === 401) {
        showSignedOut();
        return;
      }
      var code = result.payload && result.payload.error;
      var message =
        code === "confirmation_mismatch"
          ? tr("Tên đăng nhập xác nhận không đúng.", "The confirmation username does not match.")
          : code === "deletion_request_pending"
            ? tr("Bạn đã có một yêu cầu đang chờ xử lý.", "You already have a pending request.")
            : code === "password_required_before_oauth_erasure"
              ? tr(
                  "Hãy đặt mật khẩu trước khi xóa dữ liệu OAuth để không mất quyền truy cập.",
                  "Set a password before erasing OAuth data so you do not lose access."
                )
              : (result.payload && result.payload.message) ||
                tr("Không thể gửi yêu cầu. Vui lòng thử lại.", "Unable to submit the request. Please try again.");
      setFeedback(requestFeedback, "error", message);
    });
  }

  async function init() {
    document.addEventListener("usad:languagechange", function () {
      renderLinkedAccounts();
      renderRequests();
    });
    var result = await api("/auth/session");
    if (!result.ok || !result.payload || !result.payload.user) {
      showSignedOut();
      return;
    }
    state.user = result.payload.user;
    if (loginPrompt) loginPrompt.hidden = true;
    if (panel) panel.hidden = false;
    if (sessionStatus) {
      sessionStatus.dataset.kind = "info";
      sessionStatus.textContent = tr(
        "Đang xác thực: " + state.user.username,
        "Authenticated as " + state.user.username
      );
    }
    await Promise.all([loadLinkedAccounts(), loadRequests()]);
  }

  init();
})();

