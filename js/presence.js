/* USaD presence heartbeat — shared by the workspace overview and all Studios.
 * Reports which feature the signed-in user is currently using so the admin
 * command center can show online/offline, current feature and used hours. */
(function () {
  "use strict";
  var script = document.currentScript;
  var allowed = ["workspace", "database", "diagram", "vector", "chart", "notifications", "account"];
  var feature = script && script.dataset ? script.dataset.feature : "";
  if (allowed.indexOf(feature) === -1) {
    var path = String(window.location.pathname || "");
    if (path.indexOf("database-studio") !== -1) feature = "database";
    else if (path.indexOf("diagram-studio") !== -1) feature = "diagram";
    else if (path.indexOf("vector-studio") !== -1) feature = "vector";
    else if (path.indexOf("chart-studio") !== -1) feature = "chart";
    else if (path.indexOf("workspace") !== -1) feature = "workspace";
    else feature = "account";
  }

  function send() {
    if (!/^https?:$/.test(window.location.protocol)) return;
    try {
      window
        .fetch("/api/presence/heartbeat", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feature: feature, path: window.location.pathname }),
          keepalive: true
        })
        .catch(function () {});
    } catch (error) {
      /* presence must never break the app */
    }
  }

  send();
  window.setInterval(function () {
    if (!document.hidden) send();
  }, 45000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) send();
  });
})();
