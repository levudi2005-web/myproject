"use strict";

/* Live service status indicator for notifications.html#status. */
(function () {
  var output = document.getElementById("service-status");
  var refresh = document.getElementById("service-status-refresh");
  if (!output) return;

  function isEnglish() {
    return document.documentElement.lang === "en";
  }

  function tr(vi, en) {
    return isEnglish() ? en : vi;
  }

  function setStatus(state, message) {
    output.dataset.kind = state;
    output.textContent = message;
  }

  async function check() {
    setStatus("info", tr("Đang kiểm tra trạng thái dịch vụ…", "Checking service status…"));
    try {
      var response = await fetch("/api/health", { credentials: "same-origin", cache: "no-store" });
      var payload = null;
      try {
        payload = await response.json();
      } catch (error) {
        payload = null;
      }
      if (response.ok && payload && payload.status === "ok") {
        var time = new Date().toLocaleString(isEnglish() ? "en-GB" : "vi-VN");
        setStatus(
          "success",
          tr("API backend đang hoạt động bình thường · kiểm tra lúc " + time, "Backend API is operating normally · checked at " + time)
        );
        return;
      }
      setStatus(
        "error",
        tr("API backend phản hồi bất thường. Vui lòng thử lại sau.", "Backend API responded unexpectedly. Please try again later.")
      );
    } catch (error) {
      setStatus(
        "error",
        tr("Không kết nối được API backend từ trình duyệt của bạn.", "Could not reach the backend API from your browser.")
      );
    }
  }

  if (refresh) refresh.addEventListener("click", check);
  document.addEventListener("usad:languagechange", check);
  check();
})();
