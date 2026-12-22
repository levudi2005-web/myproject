"use strict";

const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "on") for (const [type, handler] of Object.entries(value)) node.addEventListener(type, handler);
    else if (key === "value") node.value = value;
    else if (key === "checked" || key === "disabled" || key === "selected" || key === "hidden") node[key] = Boolean(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child);
  }
  return node;
}

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null) continue;
    node.setAttribute(key, String(value));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

function setText(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = value === undefined || value === null || value === "" ? "—" : String(value);
}

const state = { overview: null, insights: null, security: null, announcements: [], users: [], deletionRequests: [], deletionPendingCount: 0, panel: "overview", userQuery: "", pollId: 0, currentUser: null };
const featureLabels = { workspace: "Workspace", database: "Database Studio", diagram: "Diagram Studio", vector: "Vector Studio", chart: "Chart Studio", notifications: "Thông báo", account: "Tài khoản" };

function formatBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.ceil(value / 1024)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(value) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}g ${minutes}p`;
  if (minutes > 0) return `${minutes} phút`;
  return `${seconds} giây`;
}

function statusLabel(status) {
  const labels = { active: "Hoạt động", suspended: "Tạm khóa", disabled: "Đã khóa", pending_verification: "Chờ xác thực", locked: "Đang khóa" };
  return labels[status] || status || "—";
}

function outcomeLabel(outcome) {
  const labels = { success: "Thành công", invalid_credentials: "Sai thông tin", mfa_failed: "Sai MFA/thẻ", locked: "Bị khóa", throttled: "Bị giới hạn", rejected: "Bị từ chối", error: "Lỗi" };
  return labels[outcome] || outcome || "—";
}

function workspaceStatusLabel(status) {
  const labels = { running: "đang chạy", stopped: "đã dừng", error: "lỗi", provisioning: "đang khởi tạo", not_provisioned: "chưa cấp", not_applicable: "không dùng Docker" };
  return labels[status] || status || "—";
}

function setFeedback(target, kind, message) {
  const node = typeof target === "string" ? document.getElementById(target) : target;
  if (!node) return;
  node.dataset.kind = kind;
  node.textContent = message || "";
}

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  if (themeManager) {
    themeManager.apply(next, { persist: true });
    return;
  }
  document.documentElement.dataset.theme = next;
  localStorage.setItem("usad_theme", next);
  $$("button[data-theme]").forEach((button) => {
    const selected = button.dataset.theme === next;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}
async function api(path, options = {}) {
  const init = {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: { "X-USaD-Admin": "1", ...(options.headers || {}) }
  };
  if (options.json !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.json);
  }
  const response = await fetch(`/api${path}`, init);
  let payload = null;
  try { payload = await response.json(); } catch { payload = null; }
  return { ok: response.ok, status: response.status, payload };
}

function showLogin(message, kind = "info") {
  stopPolling();
  state.currentUser = null;
  $("#admin-login-view").hidden = false;
  $("#admin-dashboard").hidden = true;
  $("#admin-logout").hidden = true;
  $("#admin-refresh").hidden = true;
  $("#admin-bell-wrap").hidden = true;
  $("#admin-display").textContent = "…";
  if (message) setFeedback("admin-login-feedback", kind, message);
}

function showDashboard(user) {
  state.currentUser = user;
  $("#admin-login-view").hidden = true;
  $("#admin-dashboard").hidden = false;
  $("#admin-logout").hidden = false;
  $("#admin-refresh").hidden = false;
  $("#admin-bell-wrap").hidden = false;
  $("#admin-display").textContent = user.displayName || user.username;
  setText("admin-role-label", (user.roles || []).includes("super_admin") ? "Super Admin" : "Quản trị viên");
  startPolling();
  switchPanel(location.hash.replace("#", "") || state.panel || "overview");
  loadAll();
}

function switchPanel(panel) {
  const allowed = ["overview", "users", "monitoring", "security", "privacy", "notifications", "insights"];
  const next = allowed.includes(panel) ? panel : "overview";
  state.panel = next;
  if (location.hash.replace("#", "") !== next) history.replaceState(null, "", `#${next}`);
  $$(".admin-nav-item").forEach((button) => button.classList.toggle("is-active", button.dataset.panel === next));
  $$("[data-panel-view]").forEach((section) => { section.hidden = section.dataset.panelView !== next; });
  if (next === "security") loadSecurity();
  if (next === "privacy") loadDeletionRequests();
  if (next === "insights") loadInsights();
  if (next === "notifications") loadAnnouncements();
  if (next === "monitoring" && state.overview) renderMonitoring();
}

function startPolling() {
  stopPolling();
  state.pollId = window.setInterval(() => {
    if (!document.hidden && state.currentUser) loadOverview({ silent: true });
  }, 45000);
}
function stopPolling() {
  if (state.pollId) window.clearInterval(state.pollId);
  state.pollId = 0;
}
function handleAuthError(result) {
  if (result && result.status === 401) {
    showLogin("Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.", "error");
    return true;
  }
  return false;
}

function openModal({ title, subtitle = "", content, actions = [], small = false }) {
  const root = $("#admin-modal-root");
  const overlay = el("div", { class: "admin-modal-overlay", role: "dialog", "aria-modal": "true", "aria-label": title });
  const close = () => overlay.remove();
  const modal = el("div", { class: `admin-modal${small ? " is-small" : ""}` }, [
    el("div", { class: "admin-modal-head" }, [
      el("div", {}, [el("h2", { text: title }), subtitle ? el("p", { text: subtitle }) : null]),
      el("button", { class: "admin-modal-close", type: "button", "aria-label": "Đóng", text: "×", on: { click: close } })
    ]),
    content,
    actions.length ? el("div", { class: "admin-modal-actions" }, actions) : null
  ]);
  overlay.appendChild(modal);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
  root.appendChild(overlay);
  return { close, modal };
}
function renderActivityChart(containerId, series = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  const data = Array.isArray(series) && series.length ? series : [];
  if (!data.length) {
    container.appendChild(el("p", { class: "dash-muted small", text: "Chưa có dữ liệu hoạt động." }));
    return;
  }
  const width = 720;
  const height = 190;
  const pad = { top: 12, right: 10, bottom: 24, left: 34 };
  const max = Math.max(1, ...data.map((item) => (Number(item.successes) || 0) + (Number(item.failures) || 0)));
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", role: "presentation" });
  for (let step = 0; step <= 4; step += 1) {
    const y = pad.top + (plotH * step) / 4;
    svg.appendChild(svgEl("line", { x1: pad.left, y1: y, x2: width - pad.right, y2: y, stroke: "var(--line)", "stroke-dasharray": "3 5", "stroke-width": 1 }));
    svg.appendChild(svgEl("text", { x: pad.left - 6, y: y + 3, "text-anchor": "end", "font-size": 9, fill: "var(--muted)" }, Math.round(max - (max * step) / 4)));
  }
  const slot = plotW / data.length;
  const barWidth = Math.max(3, Math.min(18, slot * 0.58));
  data.forEach((item, index) => {
    const success = Number(item.successes) || 0;
    const failure = Number(item.failures) || 0;
    const total = success + failure;
    const x = pad.left + index * slot + (slot - barWidth) / 2;
    const successH = (success / max) * plotH;
    const failureH = (failure / max) * plotH;
    const baseY = pad.top + plotH;
    const group = svgEl("g");
    group.appendChild(svgEl("title", {}, `${item.label || item.bucket}: ${success} thành công, ${failure} thất bại`));
    if (success > 0) group.appendChild(svgEl("rect", { x, y: baseY - successH, width: barWidth, height: Math.max(1, successH), rx: 3, fill: "var(--accent)", opacity: 0.9 }));
    if (failure > 0) group.appendChild(svgEl("rect", { x, y: baseY - successH - failureH, width: barWidth, height: Math.max(1, failureH), rx: 3, fill: "var(--warm)", opacity: 0.95 }));
    if (total === 0) group.appendChild(svgEl("rect", { x, y: baseY - 1.5, width: barWidth, height: 1.5, rx: 1, fill: "var(--line-strong)" }));
    if (index % Math.max(1, Math.ceil(data.length / 8)) === 0 || index === data.length - 1) {
      group.appendChild(svgEl("text", { x: x + barWidth / 2, y: height - 7, "text-anchor": "middle", "font-size": 9.5, fill: "var(--muted)" }, item.label || ""));
    }
    svg.appendChild(group);
  });
  container.appendChild(svg);
  container.appendChild(el("div", { class: "admin-chart-legend" }, [
    el("span", {}, [el("i", { style: "background:var(--accent)" }), "Thành công"]),
    el("span", {}, [el("i", { style: "background:var(--warm)" }), "Thất bại"])
  ]));
}

function setMeter(valueId, barId, percent, warning = 80, full = 100) {
  const safe = Math.max(0, Math.min(100, Number(percent) || 0));
  setText(valueId, `${safe}%`);
  const element = document.getElementById(barId);
  if (!element) return;
  element.style.width = `${safe}%`;
  const track = element.closest(".quota-bar");
  if (track) {
    track.classList.toggle("is-warning", safe >= warning && safe < full);
    track.classList.toggle("is-full", safe >= full);
  }
}
function renderHost(host, runtime) {
  if (!host) return;
  const cpu = host.cpu || {};
  const memory = host.memory || {};
  const disk = host.disk || {};
  const workspaceDisk = host.workspaceDisk || {};
  const dockerDisk = host.dockerDisk || {};
  setText("stat-cpu", `${cpu.usedPercent ?? 0}%`);
  setText("stat-cpu-sub", `${cpu.cores || 1} nhân · load ${(cpu.loadAverage || []).join(" / ") || "—"}`);
  setText("stat-memory", `${memory.usedPercent ?? 0}%`);
  setText("stat-memory-sub", `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}`);
  setMeter("cpu-usage-value", "cpu-usage-bar", cpu.usedPercent);
  setMeter("memory-usage-value", "memory-usage-bar", memory.usedPercent);
  setMeter("disk-usage-value", "disk-usage-bar", disk.usedPercent);
  setMeter("workspace-disk-value", "workspace-disk-bar", workspaceDisk.usedPercent);
  setMeter("docker-disk-value", "docker-disk-bar", dockerDisk.usedPercent);
  setText("cpu-cores", `${cpu.cores || 1} nhân · ${cpu.model || "CPU"}`);
  setText("memory-detail", `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}`);
  setText("disk-detail", `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}`);
  setText("workspace-disk-detail", workspaceDisk.available ? `${formatBytes(workspaceDisk.usedBytes)} / ${formatBytes(workspaceDisk.totalBytes)}` : "Không đọc được phân vùng");
  setText("docker-disk-detail", dockerDisk.available ? `${formatBytes(dockerDisk.usedBytes)} / ${formatBytes(dockerDisk.totalBytes)}` : "Không đọc được kho Docker");
  const highest = Math.max(Number(cpu.usedPercent) || 0, Number(memory.usedPercent) || 0, Number(disk.usedPercent) || 0, Number(workspaceDisk.usedPercent) || 0, Number(dockerDisk.usedPercent) || 0);
  const badge = document.getElementById("host-status-badge");
  if (badge) {
    badge.textContent = highest >= 90 ? "Nguy hiểm" : highest >= 80 ? "Cảnh báo" : "Ổn định";
    badge.className = `badge ${highest >= 90 ? "error" : highest >= 80 ? "suspended" : "running"}`;
  }
  if (runtime) {
    setText("runtime-available", runtime.available ? "Đang hoạt động" : "Không khả dụng");
    setText("runtime-image", runtime.image || "—");
    setText("runtime-quota", `${formatBytes(runtime.quotaBytes)} ext4 (hard limit)`);
    setText("runtime-memory", runtime.memoryLimit || "—");
  }
}

function renderAlerts(alerts = []) {
  const renderList = (containerId) => {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.replaceChildren();
    if (!alerts.length) { container.hidden = true; return; }
    container.hidden = false;
    for (const alert of alerts.slice(0, 8)) {
      const row = el("div", { class: `admin-alert-row sev-${alert.severity || "info"}` }, [
        el("span", { class: "admin-alert-dot" }),
        el("div", {}, [el("strong", { text: alert.title || "Cảnh báo" }), el("small", { text: alert.message || "" })])
      ]);
      if (alert.userId && alert.source === "user") {
        row.style.cursor = "pointer";
        row.addEventListener("click", () => openUserDetail(alert.userId));
      }
      container.appendChild(row);
    }
  };
  renderList("admin-alerts-banner");
  renderList("security-alerts");
  const warnings = alerts.filter((alert) => alert.source === "user");
  const warningBox = document.getElementById("admin-user-warnings");
  if (warningBox) {
    warningBox.replaceChildren();
    warningBox.hidden = warnings.length === 0;
    for (const alert of warnings) {
      warningBox.appendChild(el("div", { class: "admin-alert-row sev-warning" }, [
        el("span", { class: "admin-alert-dot" }),
        el("div", {}, [el("strong", { text: alert.title }), el("small", { text: alert.message })])
      ]));
    }
  }
  const bellCount = document.getElementById("admin-bell-count");
  const list = document.getElementById("admin-bell-list");
  if (bellCount) {
    bellCount.hidden = alerts.length === 0;
    bellCount.textContent = String(alerts.length);
  }
  setText("admin-bell-summary", `${alerts.length} cảnh báo`);
  if (list) {
    list.replaceChildren();
    if (!alerts.length) list.appendChild(el("p", { class: "dash-muted small", text: "Không có cảnh báo. Hệ thống ổn định." }));
    for (const alert of alerts) {
      const item = el("div", { class: `admin-bell-item sev-${alert.severity || "info"}${alert.userId ? " is-button" : ""}` }, [
        el("strong", { text: alert.title || "Cảnh báo" }),
        el("small", { text: alert.message || "" })
      ]);
      if (alert.userId) item.addEventListener("click", () => { closeBell(); openUserDetail(alert.userId); });
      list.appendChild(item);
    }
    for (const announcement of state.announcements.slice(0, 3)) {
      list.appendChild(el("div", { class: "admin-bell-item sev-info" }, [
        el("strong", { text: `Đã gửi: ${announcement.title}` }),
        el("small", { text: `${formatDate(announcement.createdAt)} · ${announcement.createdByUsername || "admin"}` })
      ]));
    }
  }
}

function closeBell() {
  const popover = document.getElementById("admin-bell-popover");
  const button = document.getElementById("admin-bell");
  if (popover) popover.hidden = true;
  if (button) button.setAttribute("aria-expanded", "false");
}
function renderOverview(overview) {
  const stats = overview.stats || {};
  setText("stat-total-users", stats.totalUsers ?? 0);
  setText("stat-active-users", `${stats.activeUsers ?? 0} đang hoạt động · ${stats.adminUsers ?? 0} admin`);
  setText("nav-users-count", stats.normalUsers ?? 0);
  setText("stat-online-users", stats.onlineUsers ?? 0);
  setText("stat-warning-users", `${stats.warningUsers ?? 0} tài khoản cần chú ý`);
  setText("stat-workspaces-running", stats.workspacesRunning ?? 0);
  setText("stat-workspaces-provisioned", `${stats.workspacesProvisioned ?? 0} đã cấp · ${stats.workspacesError ?? 0} lỗi`);
  setText("stat-total-used", formatBytes(stats.totalUsedBytes));
  setText("stat-quota-per-user", `${formatBytes(stats.quotaBytesPerUser)} / tài khoản`);
  renderHost(overview.monitoring, overview.runtime);
  const storage = overview.storage || {};
  const pool = Number(storage.poolUsedPercent) || 0;
  setText("runtime-pool-total", formatBytes(storage.totalPoolBytes));
  setText("runtime-pool-usage", `${formatBytes(storage.allocatedBytes)} (${storage.allocatedPercent ?? 0}%)`);
  setText("runtime-pool-real", `${formatBytes(storage.usedBytes)} (${pool}% kho)`);
  const donut = document.getElementById("storage-donut");
  if (donut) donut.style.setProperty("--pct", String(Math.min(100, Math.max(0, pool))));
  setText("storage-donut-label", `${pool}%`);
  const poolBadge = document.getElementById("storage-pool-badge");
  if (poolBadge) {
    poolBadge.textContent = pool >= 90 ? "Nguy hiểm" : pool >= 80 ? "Cảnh báo 80%" : "An toàn";
    poolBadge.className = `badge ${pool >= 90 ? "error" : pool >= 80 ? "suspended" : "running"}`;
  }
  state.users = overview.users || [];
  state.overview = overview;
  renderAlerts(overview.alerts || []);
  renderUsers();
  renderOverviewUsers();
  renderRecentLogins(overview.recentLogins || []);
  const success24 = (overview.recentLogins || []).filter((item) => item.outcome === "success").length;
  setText("login-24h-summary", `${(overview.recentLogins || []).length} sự kiện · ${success24} thành công`);
  if (state.insights) renderActivityChart("activity-chart", state.insights.activitySeries);
  if (state.panel === "monitoring") renderMonitoring();
  const stamp = document.getElementById("admin-last-refresh");
  if (stamp) stamp.textContent = `Cập nhật ${formatDate(new Date())}`;
}

function renderOverviewUsers() {
  const container = document.getElementById("overview-users-list");
  if (!container) return;
  container.replaceChildren();
  const users = state.users.filter((user) => !user.isAdmin).slice(0, 5);
  if (!users.length) {
    container.appendChild(el("p", { class: "dash-muted small", text: "Chưa có người dùng nào." }));
    return;
  }
  for (const user of users) {
    const row = el("div", { class: "admin-mini-user", role: "button", tabindex: "0" }, [
      el("span", { class: `online-dot${user.online ? " is-online" : ""}` }),
      el("div", {}, [
        el("strong", { text: user.displayName || user.username }),
        el("small", { text: `${user.online ? "Đang online" : "Offline"} · ${user.currentFeatureLabel || "Chưa vào Studio"} · ${formatBytes(user.workspace?.usedBytes)}` })
      ]),
      user.warning ? el("span", { class: "admin-warning-badge", text: "⚠" }) : null
    ]);
    row.addEventListener("click", () => openUserDetail(user.userId));
    row.addEventListener("keydown", (event) => { if (event.key === "Enter") openUserDetail(user.userId); });
    container.appendChild(row);
  }
}

function renderRecentLogins(events = []) {
  const body = document.getElementById("recent-logins-body");
  if (!body) return;
  body.replaceChildren();
  if (!events.length) {
    body.appendChild(el("tr", {}, [el("td", { colspan: "6", class: "dash-muted small", text: "Chưa có sự kiện đăng nhập." })]));
    return;
  }
  for (const event of events) {
    const good = event.outcome === "success";
    body.appendChild(el("tr", {}, [
      el("td", { text: formatDate(event.occurredAt) }),
      el("td", { text: event.username || event.identifier || "—" }),
      el("td", {}, [el("span", { class: `badge ${good ? "running" : "error"}`, text: outcomeLabel(event.outcome) })]),
      el("td", { text: event.ipAddress || "—" }),
      el("td", { text: event.location || "—" }),
      el("td", { text: event.browser || "—" })
    ]));
  }
}
function statusBadge(user) {
  const cls = user.statusCode === "active" ? "running" : user.statusCode === "suspended" ? "suspended" : "disabled";
  return el("span", { class: `badge ${cls}`, text: statusLabel(user.statusCode) });
}

function quotaCell(workspace) {
  if (!workspace || workspace.usesDocker === false) {
    return el("td", {}, [el("span", { class: "badge not_applicable", text: "Không dùng Docker" })]);
  }
  const percent = Number(workspace.usedPercent) || 0;
  const track = el("div", { class: `quota-bar${percent >= 100 ? " is-full" : percent >= 80 ? " is-warning" : ""}` }, [
    el("span", { style: `width:${Math.min(100, percent)}%` })
  ]);
  return el("td", {}, [
    el("div", { class: "dash-muted small", text: `${formatBytes(workspace.usedBytes)} / ${formatBytes(workspace.quotaBytes)}` }),
    track,
    el("div", { class: "dash-muted small", text: `${percent}% · ${workspaceStatusLabel(workspace.status)}` })
  ]);
}

function renderUsers() {
  const body = document.getElementById("admin-users-body");
  const select = document.getElementById("reset-user-select");
  if (!body) return;
  body.replaceChildren();
  if (select) select.replaceChildren();
  const query = state.userQuery.trim().toLowerCase();
  const users = state.users.filter((user) => {
    if (!query) return true;
    return `${user.username} ${user.displayName} ${user.displayName && user.displayName.toLowerCase()}`.toLowerCase().includes(query);
  });
  if (!users.length) {
    body.appendChild(el("tr", {}, [el("td", { colspan: "7", class: "dash-muted small", text: query ? "Không tìm thấy người dùng phù hợp." : "Chưa có tài khoản." })]));
  }
  for (const user of users) {
    const row = el("tr", { class: user.warning ? "admin-row-warning" : "" });
    row.appendChild(el("td", { text: String(user.userId) }));
    const nameCell = el("td", {}, [
      el("div", { class: "admin-user-cell" }, [
        el("strong", { text: `${user.displayName || user.username} ${user.online ? "🟢" : "⚪"}` }),
        el("small", { text: `@${user.username} · ${user.emailMasked || "—"}` }),
        user.warning ? el("span", { class: "admin-warning-badge", text: `⚠ ${user.warnings.map((item) => item.label).join(" · ")}` }) : null
      ])
    ]);
    row.appendChild(nameCell);
    row.appendChild(el("td", {}, [statusBadge(user), el("div", { class: "dash-muted small", style: "margin-top:4px", text: (user.roles || []).join(", ") || "user" })]));
    row.appendChild(el("td", {}, [
      el("div", { class: "admin-user-meta" }, [
        el("b", { text: user.online ? "Đang online" : "Offline" }),
        el("span", { text: user.lastIp ? `IP ${user.lastIp}` : "Chưa có phiên" }),
        el("span", { text: user.lastLocation || "—" }),
        el("span", { text: user.lastBrowser || "—" })
      ])
    ]));
    row.appendChild(quotaCell(user.workspace));
    row.appendChild(el("td", {}, [
      el("div", { class: "admin-user-meta" }, [
        el("b", { text: user.currentFeatureLabel || "—" }),
        el("span", { text: user.currentPath || "Chưa ghi nhận" }),
        el("span", { text: `Tổng dùng: ${formatDuration(user.usageSeconds)}` })
      ])
    ]));
    const actions = el("div", { class: "admin-actions" }, [
      el("button", { class: "primary-button mini-button", type: "button", text: "Chi tiết", on: { click: () => openUserDetail(user.userId) } }),
      user.isAdmin ? null : el("button", {
        class: "ghost-button mini-button",
        type: "button",
        text: user.statusCode === "active" ? "Khóa" : "Mở khóa",
        on: { click: () => updateStatus(user.userId, user.statusCode === "active" ? "suspended" : "active") }
      })
    ]);
    row.appendChild(el("td", {}, [actions]));
    body.appendChild(row);
    if (select && !user.isAdmin) select.appendChild(el("option", { value: String(user.userId), text: `${user.username} (#${user.userId})` }));
  }
}
function kvList(entries) {
  return el("dl", { class: "dash-kv" }, entries.filter(Boolean).map(([label, value]) => el("div", {}, [el("dt", { text: label }), el("dd", { text: value })])));
}

function detailTable(columns, rows) {
  if (!rows.length) return el("p", { class: "dash-muted small", text: "Chưa có dữ liệu." });
  const head = el("tr", {}, columns.map((column) => el("th", { text: column })));
  const body = rows.map((cells) => el("tr", {}, cells.map((cell, index) => el("td", { text: cell === null || cell === undefined || cell === "" ? "—" : String(cell), class: index === 0 ? "nowrap" : "" }))));
  return el("div", { class: "admin-detail-tables" }, [el("table", { class: "admin-detail-table" }, [el("thead", {}, [head]), el("tbody", {}, body)])]);
}

async function openUserDetail(userId) {
  setFeedback("admin-users-feedback", "info", "Đang tải chi tiết người dùng…");
  try {
    const result = await api(`/admin/users/activity?userId=${encodeURIComponent(userId)}`);
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload) {
      setFeedback("admin-users-feedback", "error", (result.payload && result.payload.message) || "Không thể tải chi tiết người dùng.");
      return;
    }
    setFeedback("admin-users-feedback", "info", "");
    const activity = result.payload;
    const user = activity.user;
    const overviewUser = state.users.find((item) => item.userId === user.userId);
    const workspace = overviewUser?.workspace || null;
    const profileBlock = el("div", { class: "admin-detail-block" }, [
      el("h3", { text: "Hồ sơ & bảo mật" }),
      kvList([
        ["Họ tên hiển thị", user.displayName],
        ["Username", `@${user.username}`],
        ["Email (đã che)", user.emailMasked || "—"],
        ["Trạng thái", statusLabel(user.statusCode)],
        ["Ngày tạo", formatDate(user.createdAt)],
        ["Online", activity.online ? "Đang trực tuyến" : "Offline"],
        ["Lần cuối hoạt động", formatDate(activity.lastSeenAt)],
        ["Tổng thời gian dùng", formatDuration(activity.usageSeconds)]
      ])
    ]);
    const usageBlock = el("div", { class: "admin-detail-block" }, [
      el("h3", { text: "Dung lượng & chức năng hiện tại" }),
      kvList([
        ["Chức năng đang mở", activity.currentFeature?.label || "Chưa có heartbeat"],
        ["Đường dẫn", activity.currentFeature?.path || "—"],
        ["Dung lượng workspace", workspace ? `${formatBytes(workspace.usedBytes)} / ${formatBytes(workspace.quotaBytes)} (${workspace.usedPercent || 0}%)` : "Không có workspace"],
        ["Trạng thái Docker", workspace ? workspaceStatusLabel(workspace.status) : "—"],
        ["Phiên đang mở", `${activity.sessions.filter((item) => item.activeRecently).length} phiên gần đây`]
      ])
    ]);
    const sessionTable = detailTable(
      ["IP", "Vị trí", "Trình duyệt / thiết bị", "Bắt đầu", "Hoạt động cuối"],
      activity.sessions.map((item) => [item.ipAddress, item.location?.label, `${item.browser} · ${item.os} · ${item.device}`, formatDate(item.createdAt), formatDate(item.lastSeenAt)])
    );
    const loginTable = detailTable(
      ["Thời gian", "Kết quả", "IP", "Vị trí", "Trình duyệt"],
      activity.loginHistory.map((item) => [formatDate(item.occurredAt), outcomeLabel(item.outcome), item.ipAddress, item.location?.label, `${item.browser} · ${item.os}`])
    );
    const featureTable = detailTable(
      ["Chức năng", "Tổng thời gian", "Lần cuối", "Đường dẫn"],
      activity.featureUsage.map((item) => [item.label, formatDuration(item.totalSeconds), formatDate(item.lastSeenAt), item.path || "—"])
    );
    const content = el("div", { class: "form-stack" }, [
      activity.warnings.length ? el("div", { class: "admin-detail-warning", text: `⚠ Cảnh báo vàng: ${activity.warnings.map((item) => item.label).join(" · ")}. Hãy kiểm tra các phiên và IP bên dưới.` }) : null,
      el("div", { class: "admin-detail-grid" }, [profileBlock, usageBlock]),
      el("div", { class: "admin-detail-block" }, [el("h3", { text: "Phiên đăng nhập hiện tại" }), sessionTable]),
      el("div", { class: "admin-detail-block" }, [el("h3", { text: "Lịch sử đăng nhập gần đây" }), loginTable]),
      el("div", { class: "admin-detail-block" }, [el("h3", { text: "Thống kê chức năng đã dùng" }), featureTable]),
      renderUserControls(activity, overviewUser, () => {})
    ]);
    const modal = openModal({ title: `${user.displayName || user.username} (#${user.userId})`, subtitle: "Chi tiết truy cập, thiết bị, vị trí và thao tác quản trị", content });
    // Re-bind controls with close callback after modal exists.
    const controlsSlot = content.lastElementChild;
    if (controlsSlot) controlsSlot.replaceWith(renderUserControls(activity, overviewUser, () => modal.close()));
  } catch {
    setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
  }
}
function renderUserControls(activity, overviewUser, close) {
  const user = activity.user;
  if (overviewUser?.isAdmin) {
    return el("div", { class: "admin-detail-block" }, [
      el("h3", { text: "Tài khoản quản trị" }),
      el("p", { class: "dash-muted small", text: "Tài khoản admin không sử dụng workspace người dùng và không thể khóa/xóa từ màn hình này." })
    ]);
  }
  const statusSelect = el("select", {}, ["active", "suspended", "disabled"].map((value) => el("option", { value, text: statusLabel(value), selected: value === user.statusCode })));
  const statusButton = el("button", { class: "ghost-button mini-button", type: "button", text: "Lưu trạng thái", on: { click: async () => { if (await updateStatus(user.userId, statusSelect.value)) close(); } } });
  const quotaInput = el("input", { type: "number", min: "16", step: "1", value: String(Math.round((overviewUser?.workspace?.quotaBytes || 104857600) / (1024 * 1024))), "aria-label": "Hạn mức MB" });
  const quotaButton = el("button", { class: "ghost-button mini-button", type: "button", text: "Đặt hạn mức (MB)", on: { click: async () => { if (await updateQuota(user.userId, Number(quotaInput.value))) close(); } } });
  const workspaceButtons = ["start", "stop", "restart"].map((action) =>
    el("button", { class: "ghost-button mini-button", type: "button", text: action === "start" ? "Start" : action === "stop" ? "Stop" : "Restart", on: { click: async () => { if (await workspaceAction(user.userId, action)) close(); } } })
  );
  const passwordInput = el("input", { type: "text", maxlength: "200", autocomplete: "off", placeholder: "Mật khẩu mới ≥ 12 ký tự, đủ loại", "aria-label": "Mật khẩu mới" });
  const passwordButton = el("button", { class: "ghost-button mini-button", type: "button", text: "Đặt lại mật khẩu", on: { click: async () => { if (await resetPassword(user.userId, passwordInput.value)) close(); } } });
  const deleteButton = el("button", { class: "danger-button mini-button", type: "button", text: "Xóa tài khoản", on: { click: () => confirmDeleteUser(user, close) } });
  return el("div", { class: "admin-detail-block" }, [
    el("h3", { text: "Thao tác quản trị" }),
    el("div", { class: "form-stack" }, [
      el("div", { class: "inline-form" }, [statusSelect, statusButton]),
      el("div", { class: "inline-form" }, [quotaInput, quotaButton, ...workspaceButtons]),
      el("div", { class: "inline-form" }, [passwordInput, passwordButton]),
      el("div", { class: "inline-form" }, [deleteButton]),
      el("p", { class: "dash-muted small", text: "Xóa tài khoản là xóa mềm: khóa đăng nhập, thu hồi mọi phiên, dừng workspace, giữ lại lịch sử audit bất biến." })
    ])
  ]);
}

async function updateStatus(userId, status) {
  setFeedback("admin-users-feedback", "info", "Đang cập nhật trạng thái tài khoản…");
  try {
    const result = await api("/admin/users/status", { method: "POST", json: { userId, status } });
    if (handleAuthError(result)) return false;
    if (!result.ok) { setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể cập nhật trạng thái."); return false; }
    setFeedback("admin-users-feedback", "success", `Đã đặt trạng thái: ${statusLabel(status)}.`);
    await loadOverview();
    return true;
  } catch {
    setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
    return false;
  }
}

async function workspaceAction(userId, action) {
  setFeedback("admin-users-feedback", "info", `Đang thực hiện ${action} workspace…`);
  try {
    const result = await api("/admin/workspaces/action", { method: "POST", json: { userId, action } });
    if (handleAuthError(result)) return false;
    if (!result.ok) { setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể điều khiển workspace."); return false; }
    setFeedback("admin-users-feedback", "success", `Đã ${action} workspace Docker.`);
    await loadOverview();
    return true;
  } catch {
    setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
    return false;
  }
}

async function updateQuota(userId, quotaMB) {
  if (!Number.isInteger(quotaMB) || quotaMB < 16) {
    setFeedback("admin-users-feedback", "error", "Hạn mức phải là số nguyên lớn hơn hoặc bằng 16 MB.");
    return false;
  }
  setFeedback("admin-users-feedback", "info", `Đang đặt hạn mức ${quotaMB} MB…`);
  try {
    const result = await api("/admin/users/quota", { method: "POST", json: { userId, quotaMB } });
    if (handleAuthError(result)) return false;
    if (!result.ok) { setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể cập nhật hạn mức."); return false; }
    setFeedback("admin-users-feedback", "success", `Đã đặt hạn mức ${quotaMB} MB${result.payload?.resized ? " (đã mở rộng ext4)" : ""}.`);
    await loadOverview();
    return true;
  } catch {
    setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
    return false;
  }
}

async function resetPassword(userId, password) {
  setFeedback("admin-users-feedback", "info", "Đang đặt lại mật khẩu…");
  try {
    const result = await api("/admin/users/password", { method: "POST", json: { userId, password } });
    if (handleAuthError(result)) return false;
    if (!result.ok) { setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể đặt lại mật khẩu."); return false; }
    setFeedback("admin-users-feedback", "success", "Đã đặt lại mật khẩu và thu hồi mọi phiên của người dùng.");
    await loadOverview();
    return true;
  } catch {
    setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
    return false;
  }
}
function confirmDeleteUser(user, closeDetail) {
  const confirmButton = el("button", { class: "danger-button", type: "button", text: "Xác nhận xóa", on: { click: async () => {
    confirmButton.disabled = true;
    setFeedback("admin-users-feedback", "info", `Đang xóa tài khoản ${user.username}…`);
    try {
      const result = await api("/admin/users/delete", { method: "POST", json: { userId: user.userId } });
      if (handleAuthError(result)) return;
      if (!result.ok) { setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể xóa tài khoản."); confirmButton.disabled = false; return; }
      dialog.close();
      closeDetail();
      setFeedback("admin-users-feedback", "success", `Đã xóa tài khoản ${user.username}: khóa đăng nhập, thu hồi phiên, dừng workspace.`);
      await loadOverview();
    } catch {
      setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
      confirmButton.disabled = false;
    }
  } } });
  const dialog = openModal({
    title: `Xóa tài khoản ${user.username}?`,
    subtitle: "Hành động này không thể hoàn tác từ giao diện.",
    small: true,
    content: el("p", { class: "dash-muted small", text: "Tài khoản sẽ bị khóa vĩnh viễn, mọi phiên bị thu hồi và workspace Docker bị dừng. Nhật ký kiểm toán vẫn được giữ nguyên theo chính sách bất biến." }),
    actions: [el("button", { class: "ghost-button", type: "button", text: "Hủy", on: { click: () => dialog.close() } }), confirmButton]
  });
}

function fillKv(containerId, entries) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren(...entries.map(([label, value]) => el("div", {}, [el("dt", { text: label }), el("dd", { text: value === undefined || value === null || value === "" ? "—" : String(value) })])));
}

function renderMfaStatus(status) {
  const enabled = Boolean(status && status.enabled);
  const pending = Boolean(status && status.pending);
  setText("mfa-status", enabled ? "Đang bật" : pending ? "Đang chờ xác nhận" : "Đang tắt");
  const badge = document.getElementById("mfa-status");
  if (badge) badge.className = `badge ${enabled ? "running" : pending ? "suspended" : "stopped"}`;
  $("#mfa-enroll-actions").hidden = enabled;
  $("#mfa-disable-panel").hidden = !enabled;
  if (enabled) $("#mfa-enroll-panel").hidden = true;
}

function renderSecurityCenter(center) {
  const chain = center.auditChain || {};
  setText("security-chain-status", chain.valid ? "Hợp lệ" : `Không hợp lệ${chain.brokenAt ? ` tại #${chain.brokenAt}` : ""}`);
  setText("security-chain-detail", `${chain.checkedEntries ?? 0} mục chuỗi · ${chain.legacyEntries ?? 0} legacy · head #${chain.lastAuditId ?? "—"} · ${String(chain.lastHash || "").slice(0, 12)}… · head khớp: ${chain.chainHeadMatches ? "có" : "không"}`);
  const chainBadge = document.getElementById("security-chain-badge");
  if (chainBadge) { chainBadge.textContent = chain.valid ? "Bất biến hợp lệ" : "Sai lệch"; chainBadge.className = `badge ${chain.valid ? "running" : "error"}`; }
  const login = center.loginEvents24h || {};
  setText("security-login-stats", `${login.successes ?? 0} thành công / ${login.failures ?? 0} thất bại${login.lastEventAt ? ` · gần nhất ${formatDate(login.lastEventAt)}` : ""}`);
  const failed = center.failedLogins15m || {};
  const failedEl = document.getElementById("security-failed-15m");
  if (failedEl) {
    failedEl.textContent = `${failed.failed ?? 0} lần từ ${failed.sourceIps ?? 0} IP (${failed.targets ?? 0} tài khoản)`;
    failedEl.style.color = Number(failed.failed) >= 10 ? "var(--danger)" : "";
  }
  setText("security-otp-mode", center.otpDevMode ? "BẬT — không dùng cho production" : "TẮT — OTP không trả về trong API");
  setText("security-generated", formatDate(center.generatedAt));
  const card = center.securityCard || {};
  const cardBadge = document.getElementById("card-status-badge");
  if (cardBadge) { cardBadge.textContent = card.hasCard ? "Đang bảo vệ" : "Chưa phát hành"; cardBadge.className = `badge ${card.hasCard ? "running" : "suspended"}`; }
  fillKv("card-status", [
    ["Trạng thái thẻ", card.hasCard ? "Đang hoạt động — bắt buộc khi đăng nhập" : "Chưa phát hành"],
    ["Mã thẻ", card.cardMasked || "—"],
    ["Cấp lần đầu", formatDate(card.issuedAt)],
    ["Xoay gần nhất", formatDate(card.rotatedAt)],
    ["Dùng gần nhất", formatDate(card.lastUsedAt)]
  ]);
  const issueButton = document.getElementById("card-issue-button");
  if (issueButton) issueButton.textContent = card.hasCard ? "Xoay thẻ bảo mật mới" : "Phát hành thẻ bảo mật";
  renderAlerts(center.alerts || []);
  renderMfaStatus(center.mfa);
}
async function loadMfaStatus() {
  try {
    const result = await api("/admin/mfa/status");
    if (result.ok && result.payload) renderMfaStatus(result.payload);
  } catch {
    /* non-blocking */
  }
}

async function loadSecurity() {
  if (!state.currentUser) return;
  try {
    const result = await api("/admin/security-center");
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload) {
      setFeedback("security-feedback", "error", result.payload?.message || "Không thể tải trung tâm bảo mật.");
      return;
    }
    state.security = result.payload;
    renderSecurityCenter(result.payload);
    setFeedback("security-feedback", "info", "");
  } catch {
    setFeedback("security-feedback", "error", "Không thể kết nối API quản trị.");
  }
  await Promise.all([loadSecurityEvents(), loadAuditLogs(), loadMfaStatus()]);
}

async function loadSecurityEvents() {
  try {
    const result = await api("/admin/security-events?limit=80");
    if (handleAuthError(result) || !result.ok) return;
    const container = document.getElementById("security-events-body");
    if (!container) return;
    container.replaceChildren();
    const events = result.payload?.events || [];
    if (!events.length) {
      container.appendChild(el("p", { class: "dash-muted small", text: "Chưa ghi nhận sự kiện bảo mật nào." }));
      return;
    }
    for (const event of events.slice(0, 40)) {
      const details = event.details && Object.keys(event.details).length ? JSON.stringify(event.details) : "";
      container.appendChild(el("div", { class: "admin-event-row" }, [
        el("strong", { text: `${event.eventCode}${event.username ? ` · ${event.username}` : ""}` }),
        el("small", { text: `${formatDate(event.occurredAt)}${event.actorUsername ? ` · bởi ${event.actorUsername}` : ""}` }),
        details ? el("small", { text: details.slice(0, 220) }) : null
      ]));
    }
  } catch {
    /* non-blocking */
  }
}

async function loadAuditLogs() {
  try {
    const result = await api("/admin/audit-logs?limit=200");
    if (handleAuthError(result)) return;
    const body = document.getElementById("admin-audit-body");
    if (!body) return;
    body.replaceChildren();
    if (!result.ok || !result.payload) {
      setFeedback("audit-feedback", "error", result.payload?.message || "Không thể tải nhật ký kiểm toán.");
      return;
    }
    setFeedback("audit-feedback", "info", "");
    const logs = result.payload.logs || [];
    if (!logs.length) {
      body.appendChild(el("tr", {}, [el("td", { colspan: "8", class: "dash-muted small", text: "Chưa có bản ghi audit." })]));
      return;
    }
    for (const log of logs) {
      const actor = log.actorUsername ? `${log.actorUsername}${log.actorUserId ? ` (#${log.actorUserId})` : ""}` : log.actorUserId ? `#${log.actorUserId}` : "hệ thống";
      const meta = log.metadata && typeof log.metadata === "object" ? JSON.stringify(log.metadata) : "—";
      body.appendChild(el("tr", {}, [
        el("td", { text: String(log.auditId) }),
        el("td", { text: formatDate(log.occurredAt) }),
        el("td", { text: actor }),
        el("td", { text: log.actionCode || "—" }),
        el("td", { text: log.subjectType ? `${log.subjectType}${log.subjectId ? ` #${log.subjectId}` : ""}` : "—" }),
        el("td", { text: log.ipAddress || "—" }),
        el("td", { class: "dash-muted small", text: meta.length > 160 ? `${meta.slice(0, 157)}…` : meta }),
        el("td", { class: "dash-muted small", text: log.entryHash ? `${String(log.entryHash).slice(0, 12)}…` : "legacy" })
      ]));
    }
  } catch {
    setFeedback("audit-feedback", "error", "Không thể kết nối API quản trị.");
  }
}

async function issueSecurityCard() {
  const button = document.getElementById("card-issue-button");
  button.disabled = true;
  setFeedback("card-feedback", "info", "Đang phát hành thẻ bảo mật mới…");
  try {
    const result = await api("/admin/security-card/issue", { method: "POST" });
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload?.card) {
      setFeedback("card-feedback", "error", result.payload?.message || "Không thể phát hành thẻ bảo mật.");
      return;
    }
    const card = result.payload.card;
    const box = document.getElementById("card-result");
    box.hidden = false;
    box.replaceChildren(
      el("strong", { text: "Lưu ngay thông tin thẻ — chỉ hiển thị một lần" }),
      el("div", {}, ["Mã thẻ: ", el("code", { text: card.cardUid })]),
      el("div", {}, ["CSC (4 số): ", el("code", { text: card.csc })]),
      el("div", {}, ["MMD (6 số): ", el("code", { text: card.mmd })]),
      el("small", { class: "dash-muted", text: result.payload.notice || "Từ lần đăng nhập sau, nhập thêm CSC và MMD cùng mật khẩu." })
    );
    setFeedback("card-feedback", "success", "Đã cập nhật thẻ bảo mật. Hãy lưu mã CSC/MMD an toàn.");
    await loadSecurity();
  } catch {
    setFeedback("card-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    button.disabled = false;
  }
}
async function enrollMfa() {
  $("#mfa-enroll-button").disabled = true;
  setFeedback("mfa-feedback", "info", "Đang tạo khóa MFA mới…");
  try {
    const result = await api("/admin/mfa/enroll", { method: "POST" });
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload) { setFeedback("mfa-feedback", "error", result.payload?.message || "Không thể bắt đầu thiết lập MFA."); return; }
    setText("mfa-secret", result.payload.secret || "—");
    setText("mfa-otpauth", result.payload.otpauthUri || "—");
    $("#mfa-enroll-panel").hidden = false;
    $("#mfa-confirm-code").value = "";
    $("#mfa-confirm-code").focus();
    setText("mfa-status", "Đang chờ xác nhận");
    setFeedback("mfa-feedback", "info", "Đã tạo khóa MFA. Nhập mã 6 chữ số từ ứng dụng xác thực để bật.");
  } catch {
    setFeedback("mfa-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    $("#mfa-enroll-button").disabled = false;
  }
}

async function confirmMfa() {
  const code = $("#mfa-confirm-code").value.trim();
  if (!/^\d{6}$/.test(code)) { setFeedback("mfa-feedback", "error", "Mã xác thực MFA phải gồm 6 chữ số."); return; }
  $("#mfa-confirm-button").disabled = true;
  setFeedback("mfa-feedback", "info", "Đang xác nhận mã MFA…");
  try {
    const result = await api("/admin/mfa/confirm", { method: "POST", json: { code } });
    if (handleAuthError(result)) return;
    if (!result.ok) { setFeedback("mfa-feedback", "error", result.payload?.message || "Không thể xác nhận MFA."); return; }
    $("#mfa-enroll-panel").hidden = true;
    $("#mfa-confirm-code").value = "";
    setFeedback("mfa-feedback", "success", "Đã bật MFA cho tài khoản quản trị.");
    await loadSecurity();
  } catch {
    setFeedback("mfa-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    $("#mfa-confirm-button").disabled = false;
  }
}

async function disableMfa() {
  const code = $("#mfa-disable-code").value.trim();
  if (!/^\d{6}$/.test(code)) { setFeedback("mfa-feedback", "error", "Mã xác thực MFA phải gồm 6 chữ số."); return; }
  $("#mfa-disable-button").disabled = true;
  setFeedback("mfa-feedback", "info", "Đang tắt MFA…");
  try {
    const result = await api("/admin/mfa/disable", { method: "POST", json: { code } });
    if (handleAuthError(result)) return;
    if (!result.ok) { setFeedback("mfa-feedback", "error", result.payload?.message || "Không thể tắt MFA."); return; }
    $("#mfa-disable-code").value = "";
    setFeedback("mfa-feedback", "success", "Đã tắt MFA.");
    await loadSecurity();
  } catch {
    setFeedback("mfa-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    $("#mfa-disable-button").disabled = false;
  }
}

async function loadAnnouncements() {
  try {
    const result = await api("/admin/notifications?limit=40");
    if (handleAuthError(result) || !result.ok) return;
    state.announcements = result.payload?.announcements || [];
    setText("admin-notif-count", state.announcements.length);
    const container = document.getElementById("admin-notifications-list");
    if (container) {
      container.replaceChildren();
      if (!state.announcements.length) container.appendChild(el("p", { class: "dash-muted small", text: "Chưa gửi thông báo nào." }));
      for (const item of state.announcements) {
        container.appendChild(el("div", { class: "admin-announcement" }, [
          el("strong", { text: item.title }),
          el("p", { text: item.body }),
          el("small", { text: `${formatDate(item.createdAt)} · ${item.createdByUsername || "admin"}` })
        ]));
      }
    }
    const select = document.getElementById("admin-notif-user");
    if (select) {
      const current = select.value;
      select.replaceChildren(...state.users.filter((user) => !user.isAdmin).map((user) => el("option", { value: String(user.userId), text: `${user.displayName || user.username} (@${user.username})` })));
      if (current) select.value = current;
    }
    if (state.overview) renderAlerts(state.overview.alerts || []);
  } catch {
    /* non-blocking */
  }
}
function renderFeatureStats(containerId, stats = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  if (!stats.length) {
    container.appendChild(el("p", { class: "admin-feature-empty", text: "Chưa có dữ liệu heartbeat. Dữ liệu xuất hiện khi người dùng mở workspace hoặc Studio." }));
    return;
  }
  const max = Math.max(1, ...stats.map((item) => Number(item.totalSeconds) || 0));
  for (const item of stats) {
    const percent = Math.round(((Number(item.totalSeconds) || 0) / max) * 100);
    container.appendChild(el("div", { class: "admin-feature-row" }, [
      el("div", {}, [el("b", { text: item.label || featureLabels[item.feature] || item.feature }), el("small", { text: `${item.users} người dùng · ${formatDuration(item.totalSeconds)}` })]),
      el("div", { class: "quota-bar" }, [el("span", { style: `width:${Math.max(2, percent)}%` })])
    ]));
  }
}

function renderMonitoring() {
  const overview = state.overview;
  if (!overview) return;
  const host = overview.monitoring || {};
  const strip = document.getElementById("monitor-strip");
  if (strip) {
    strip.replaceChildren();
    const tiles = [
      ["CPU", `${host.cpu?.usedPercent ?? 0}%`, `${host.cpu?.cores || 1} nhân · load ${(host.cpu?.loadAverage || []).join("/")}`, host.cpu?.warning],
      ["RAM", `${host.memory?.usedPercent ?? 0}%`, `${formatBytes(host.memory?.usedBytes)} / ${formatBytes(host.memory?.totalBytes)}`, (host.memory?.usedPercent || 0) >= 80],
      ["Ổ đĩa VPS", `${host.disk?.usedPercent ?? 0}%`, `${formatBytes(host.disk?.usedBytes)} / ${formatBytes(host.disk?.totalBytes)}`, host.disk?.warning],
      ["Workspace disk", `${host.workspaceDisk?.usedPercent ?? 0}%`, `${formatBytes(host.workspaceDisk?.usedBytes)} / ${formatBytes(host.workspaceDisk?.totalBytes)}`, host.workspaceDisk?.warning],
      ["Kho 20 GB", `${overview.storage?.poolUsedPercent ?? 0}%`, `${formatBytes(overview.storage?.usedBytes)} thực dùng`, (overview.storage?.poolUsedPercent || 0) >= 80]
    ];
    for (const [label, value, note, warn] of tiles) {
      strip.appendChild(el("div", { class: `admin-monitor-tile${warn ? " is-warning" : ""}` }, [el("small", { text: label }), el("strong", { text: value }), el("span", { text: note })]));
    }
  }
  setText("monitor-login-summary", `${overview.recentLogins?.length || 0} sự kiện gần đây`);
  if (state.insights) {
    renderActivityChart("monitoring-activity-chart", state.insights.activitySeries);
    renderFeatureStats("feature-stats", state.insights.featureStats || []);
  }
}

function renderRankList(containerId, rows, labelKey = "label") {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  if (!rows.length) { container.appendChild(el("p", { class: "dash-muted small", text: "Chưa có dữ liệu." })); return; }
  for (const row of rows.slice(0, 12)) {
    container.appendChild(el("div", { class: "admin-rank-row" }, [
      el("span", { text: row[labelKey] || row.actionCode || row.outcome || row.eventCode || "—" }),
      el("b", { text: String(row.total ?? row.count ?? 0) })
    ]));
  }
}

function renderFlowMap(flow = []) {
  const container = document.getElementById("flow-map");
  if (!container) return;
  container.replaceChildren();
  for (const node of flow) {
    container.appendChild(el("div", { class: "admin-flow-node" }, [
      el("strong", { text: node.label }),
      el("small", { text: node.note || "" }),
      node.next?.length ? el("em", { text: `→ ${node.next.join(", ")}` }) : null
    ]));
  }
}

async function loadInsights() {
  try {
    const result = await api("/admin/insights");
    if (handleAuthError(result) || !result.ok || !result.payload) return;
    state.insights = result.payload;
    renderActivityChart("activity-chart", result.payload.activitySeries);
    renderActivityChart("monitoring-activity-chart", result.payload.activitySeries);
    renderFeatureStats("feature-stats", result.payload.featureStats || []);
    renderFeatureStats("insight-feature-stats", result.payload.featureStats || []);
    renderFlowMap(result.payload.flow || []);
    renderRankList("audit-action-stats", (result.payload.auditActions || []).map((item) => ({ label: item.actionCode, total: item.total })));
    renderRankList("login-outcome-stats", (result.payload.loginOutcomes || []).map((item) => ({ label: outcomeLabel(item.outcome), total: item.total })));
    renderRankList("security-event-stats", (result.payload.securityStats || []).map((item) => ({ label: item.eventCode, total: item.total })));
  } catch {
    /* non-blocking */
  }
}

async function loadOverview({ silent = false } = {}) {
  if (!state.currentUser) return;
  try {
    const result = await api("/admin/overview");
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload) {
      if (!silent) setFeedback("admin-users-feedback", "error", result.payload?.message || "Không thể tải dữ liệu quản trị.");
      return;
    }
    renderOverview(result.payload);
  } catch {
    if (!silent) setFeedback("admin-users-feedback", "error", "Không thể kết nối API quản trị.");
  }
}

async function loadAll() {
  await Promise.all([loadOverview(), loadInsights(), loadAnnouncements(), loadDeletionRequests()]);
  if (state.panel === "security") await loadSecurity();
  if (state.panel === "monitoring") renderMonitoring();
}

const deletionScopeLabels = { account: "Xóa tài khoản & dữ liệu", personal_data: "Xóa dữ liệu cá nhân", oauth_data: "Xóa dữ liệu OAuth" };
const deletionStatusLabels = { pending: "Chờ xử lý", processing: "Đang xử lý", completed: "Hoàn tất", rejected: "Từ chối" };

async function loadDeletionRequests() {
  try {
    const result = await api("/admin/deletion-requests?status=all&limit=100");
    if (handleAuthError(result)) return;
    if (!result.ok || !result.payload) {
      setFeedback("admin-privacy-feedback", "error", result.payload?.message || "Không thể tải yêu cầu xóa dữ liệu.");
      return;
    }
    state.deletionRequests = result.payload.requests || [];
    state.deletionPendingCount = state.deletionRequests.filter((item) => item.status === "pending").length;
    setText("nav-deletion-count", state.deletionPendingCount);
    setText("admin-deletion-count", state.deletionRequests.length);
    renderDeletionRequests();
  } catch {
    setFeedback("admin-privacy-feedback", "error", "Không thể kết nối API quản trị.");
  }
}

function renderDeletionRequests() {
  const body = document.getElementById("admin-deletion-body");
  if (!body) return;
  if (!state.deletionRequests.length) {
    body.replaceChildren(el("tr", {}, [el("td", { colspan: "7", class: "dash-muted", text: "Chưa có yêu cầu xóa dữ liệu nào." })]));
    return;
  }
  body.replaceChildren(
    ...state.deletionRequests.map((item) => {
      const actions = [];
      if (item.status === "pending") {
        actions.push(el("button", { class: "ghost-button mini-button", type: "button", text: "Duyệt xóa", on: { click: () => reviewDeletionRequest(item, "approve") } }));
        actions.push(el("button", { class: "ghost-button mini-button", type: "button", text: "Từ chối", on: { click: () => reviewDeletionRequest(item, "reject") } }));
      }
      return el("tr", {}, [
        el("td", { text: `#${item.requestId}` }),
        el("td", { text: `${item.username || "—"} (${item.emailMasked || "—"})` }),
        el("td", { text: deletionScopeLabels[item.scope] || item.scope }),
        el("td", {}, [el("span", { class: "badge", text: deletionStatusLabels[item.status] || item.status })]),
        el("td", { text: item.note || "—" }),
        el("td", { text: `${formatDate(item.requestedAt)}${item.processedAt ? " → " + formatDate(item.processedAt) : ""}` }),
        el("td", {}, actions)
      ]);
    })
  );
}

function reviewDeletionRequest(item, action) {
  const approve = action === "approve";
  const confirmButton = el("button", {
    class: approve ? "danger-button" : "primary-button",
    type: "button",
    text: approve ? "Xác nhận xóa dữ liệu" : "Xác nhận từ chối",
    on: {
      click: async () => {
        confirmButton.disabled = true;
        setFeedback("admin-privacy-feedback", "info", "Đang xử lý yêu cầu…");
        try {
          const result = await api("/admin/deletion-requests/review", {
            method: "POST",
            json: {
              requestId: item.requestId,
              action,
              note: approve ? "Đã xử lý bởi quản trị viên" : "Từ chối bởi quản trị viên"
            }
          });
          if (handleAuthError(result)) return;
          if (!result.ok) {
            setFeedback("admin-privacy-feedback", "error", result.payload?.message || "Không thể xử lý yêu cầu.");
            confirmButton.disabled = false;
            return;
          }
          dialog.close();
          setFeedback(
            "admin-privacy-feedback",
            "success",
            approve
              ? `Đã xóa dữ liệu theo yêu cầu #${item.requestId} (hồ sơ, thông tin đăng nhập, liên kết OAuth và workspace).`
              : `Đã từ chối yêu cầu #${item.requestId}.`
          );
          await Promise.all([loadDeletionRequests(), loadOverview()]);
        } catch {
          setFeedback("admin-privacy-feedback", "error", "Không thể kết nối API quản trị.");
          confirmButton.disabled = false;
        }
      }
    }
  });
  const dialog = openModal({
    title: `${approve ? "Duyệt xóa dữ liệu" : "Từ chối yêu cầu"} #${item.requestId}?`,
    subtitle: `${item.username || "?"} · ${deletionScopeLabels[item.scope] || item.scope}`,
    small: true,
    content: el("p", {
      class: "dash-muted small",
      text: approve
        ? "Hành động này không thể hoàn tác: phiên bị thu hồi, hồ sơ/thông tin đăng nhập/liên kết OAuth bị xóa, workspace bị thanh lý và tên/email được thay bằng giá trị giả định danh. Nhật ký kiểm toán bất biến vẫn được giữ."
        : "Yêu cầu sẽ được đánh dấu từ chối; người dùng thấy trạng thái này trong trang Xóa dữ liệu cá nhân."
    }),
    actions: [
      el("button", { class: "ghost-button", type: "button", text: "Hủy", on: { click: () => dialog.close() } }),
      confirmButton
    ]
  });
}
function generateStrongPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%^&*-_=+";
  const all = upper + lower + digits + special;
  const bytes = new Uint32Array(20);
  crypto.getRandomValues(bytes);
  const chars = [upper[bytes[0] % upper.length], lower[bytes[1] % lower.length], digits[bytes[2] % digits.length], special[bytes[3] % special.length]];
  for (let index = 4; index < bytes.length; index += 1) chars.push(all[bytes[index] % all.length]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = bytes[index] % (index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join("");
}

const loginForm = $("#admin-login-form");
const passwordToggle = $("#admin-password-toggle");
if (passwordToggle) {
  passwordToggle.addEventListener("click", () => {
    const input = $("#admin-password");
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    passwordToggle.setAttribute("aria-pressed", String(!visible));
    passwordToggle.setAttribute("aria-label", visible ? "Hiện mật khẩu" : "Ẩn mật khẩu");
    input.focus();
  });
}

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const identifier = $("#admin-identifier").value.trim();
    const password = $("#admin-password").value;
    const csc = $("#admin-csc-code").value.trim();
    const mmd = $("#admin-mmd-code").value.trim();
    const mfa = $("#admin-mfa-code").value.trim();
    if (!identifier || !password) {
      setFeedback("admin-login-feedback", "error", "Vui lòng nhập tên đăng nhập/email và mật khẩu.");
      return;
    }
    if ((csc || mmd) && (!/^\d{4}$/.test(csc) || !/^\d{6}$/.test(mmd))) {
      setFeedback("admin-login-feedback", "error", "CSC phải gồm 4 số và MMD phải gồm 6 số.");
      return;
    }
    if (!$("#admin-mfa-field").hidden && !/^\d{6}$/.test(mfa)) {
      setFeedback("admin-login-feedback", "error", "Vui lòng nhập mã xác thực MFA gồm 6 chữ số.");
      return;
    }
    const button = $("#admin-login-button");
    button.disabled = true;
    setFeedback("admin-login-feedback", "info", "Đang xác thực cổng quản trị…");
    try {
      const result = await api("/admin/login", {
        method: "POST",
        json: { identifier, password, ...(csc ? { cscCode: csc, mmdCode: mmd } : {}), ...(mfa ? { mfaCode: mfa } : {}) }
      });
      if (!result.ok || !result.payload?.user) {
        const payload = result.payload || {};
        if (payload.cardRequired) {
          $("#admin-csc-code").focus();
        }
        if (payload.mfaRequired) {
          $("#admin-mfa-field").hidden = false;
          $("#admin-mfa-code").focus();
        }
        setFeedback("admin-login-feedback", "error", payload.message || "Không thể đăng nhập quản trị.");
        return;
      }
      $("#admin-password").value = "";
      $("#admin-csc-code").value = "";
      $("#admin-mmd-code").value = "";
      if ($("#admin-mfa-code")) $("#admin-mfa-code").value = "";
      setFeedback("admin-login-feedback", "info", "");
      showDashboard(result.payload.user);
    } catch {
      setFeedback("admin-login-feedback", "error", "Không thể kết nối API quản trị.");
    } finally {
      button.disabled = false;
    }
  });
}

$("#admin-logout").addEventListener("click", async () => {
  try { await api("/admin/logout", { method: "POST" }); } catch { /* ignore */ }
  showLogin("Đã đăng xuất khỏi cổng quản trị.", "info");
});

$("#admin-refresh").addEventListener("click", () => loadAll());
$("#refresh-users").addEventListener("click", () => loadOverview());
$("#refresh-monitoring").addEventListener("click", () => loadAll());
$("#refresh-security").addEventListener("click", () => loadSecurity());
$("#refresh-privacy").addEventListener("click", () => loadDeletionRequests());
$("#refresh-audit").addEventListener("click", () => loadAuditLogs());
$("#mfa-enroll-button").addEventListener("click", enrollMfa);
$("#mfa-confirm-button").addEventListener("click", confirmMfa);
$("#mfa-disable-button").addEventListener("click", disableMfa);
$("#card-issue-button").addEventListener("click", issueSecurityCard);
$("#generate-password").addEventListener("click", () => { $("#new-password").value = generateStrongPassword(); });

$("#admin-bell").addEventListener("click", () => {
  const popover = $("#admin-bell-popover");
  const willOpen = popover.hidden;
  popover.hidden = !willOpen;
  $("#admin-bell").setAttribute("aria-expanded", String(willOpen));
});
document.addEventListener("click", (event) => {
  const wrap = document.getElementById("admin-bell-wrap");
  if (wrap && !wrap.contains(event.target)) closeBell();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeBell();
    const overlay = $(".admin-modal-overlay");
    if (overlay) overlay.remove();
  }
});

if (!themeManager) {
  $$("button[data-theme]").forEach((button) => button.addEventListener("click", () => applyTheme(button.dataset.theme)));
}
$$(".admin-nav-item").forEach((button) => button.addEventListener("click", () => switchPanel(button.dataset.panel)));
$$("[data-goto-panel]").forEach((button) => button.addEventListener("click", () => switchPanel(button.dataset.gotoPanel)));
$("#user-search").addEventListener("input", (event) => {
  state.userQuery = event.target.value;
  renderUsers();
});
window.addEventListener("hashchange", () => {
  const panel = location.hash.replace("#", "");
  if (panel && panel !== state.panel) switchPanel(panel);
});
$("#create-user-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = $("#new-username").value.trim();
  const email = $("#new-email").value.trim();
  const password = $("#new-password").value;
  const displayName = $("#new-display-name").value.trim();
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
    setFeedback("create-user-feedback", "error", "Tên đăng nhập phải gồm 3–32 ký tự chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.");
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFeedback("create-user-feedback", "error", "Email không hợp lệ.");
    return;
  }
  if (password.length < 12 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^\w\s]/.test(password)) {
    setFeedback("create-user-feedback", "error", "Mật khẩu cần tối thiểu 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.");
    return;
  }
  const button = $("#create-user-button");
  button.disabled = true;
  setFeedback("create-user-feedback", "info", "Đang tạo tài khoản và workspace Docker 100 MB…");
  try {
    const result = await api("/admin/users", { method: "POST", json: { username, email, password, displayName } });
    if (handleAuthError(result)) return;
    if (!result.ok) {
      setFeedback("create-user-feedback", "error", result.payload?.message || "Không thể tạo tài khoản.");
      return;
    }
    const created = result.payload?.user;
    setFeedback("create-user-feedback", "success", `Đã tạo ${created ? created.username : username} với Docker workspace 100 MB.`);
    event.target.reset();
    await loadOverview();
  } catch {
    setFeedback("create-user-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    button.disabled = false;
  }
});

$("#reset-password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const userId = Number.parseInt($("#reset-user-select").value, 10);
  const password = $("#reset-password-input").value;
  if (!userId || !password) {
    setFeedback("reset-password-feedback", "error", "Chọn người dùng và nhập mật khẩu mới.");
    return;
  }
  setFeedback("reset-password-feedback", "info", "Đang đặt lại mật khẩu…");
  try {
    const result = await api("/admin/users/password", { method: "POST", json: { userId, password } });
    if (handleAuthError(result)) return;
    if (!result.ok) {
      setFeedback("reset-password-feedback", "error", result.payload?.message || "Không thể đặt lại mật khẩu.");
      return;
    }
    $("#reset-password-input").value = "";
    setFeedback("reset-password-feedback", "success", "Đã đặt lại mật khẩu và thu hồi mọi phiên của người dùng.");
    await loadOverview();
  } catch {
    setFeedback("reset-password-feedback", "error", "Không thể kết nối API quản trị.");
  }
});

$("#admin-notif-audience").addEventListener("change", (event) => {
  const specific = event.target.value === "user";
  $("#admin-notif-user").disabled = !specific;
});
$("#admin-notification-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = $("#admin-notif-title").value.trim();
  const body = $("#admin-notif-body").value.trim();
  const audience = $("#admin-notif-audience").value === "user" ? "user" : "all";
  const userId = audience === "user" ? Number.parseInt($("#admin-notif-user").value, 10) : null;
  if (title.length < 3) { setFeedback("admin-notif-feedback", "error", "Tiêu đề cần ít nhất 3 ký tự."); return; }
  if (!body) { setFeedback("admin-notif-feedback", "error", "Nội dung không được để trống."); return; }
  const button = $("#admin-notif-send");
  button.disabled = true;
  setFeedback("admin-notif-feedback", "info", "Đang gửi thông báo…");
  try {
    const result = await api("/admin/notifications", { method: "POST", json: { title, body, audience, userId } });
    if (handleAuthError(result)) return;
    if (!result.ok) { setFeedback("admin-notif-feedback", "error", result.payload?.message || "Không thể gửi thông báo."); return; }
    setFeedback("admin-notif-feedback", "success", `Đã gửi tới ${result.payload?.recipients ?? 0} người dùng.`);
    $("#admin-notif-title").value = "";
    $("#admin-notif-body").value = "";
    await loadAnnouncements();
  } catch {
    setFeedback("admin-notif-feedback", "error", "Không thể kết nối API quản trị.");
  } finally {
    button.disabled = false;
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.currentUser) loadOverview({ silent: true });
});

(async () => {
  applyTheme(localStorage.getItem("usad_theme") === "dark" ? "dark" : "light");
  try {
    const result = await api("/admin/session");
    if (result.ok && result.payload?.user) {
      showDashboard(result.payload.user);
      return;
    }
  } catch {
    /* fall through */
  }
  showLogin();
})();













