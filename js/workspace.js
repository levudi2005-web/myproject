"use strict";

const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;

const translations = {
  vi: {
    "nav.home": "Trang chủ",
    "nav.studio": "Database Studio",
    "nav.studioDiagram": "Diagram Studio",
    "nav.studioVector": "Vector Studio",
    "nav.studioChart": "Chart Studio",
    "nav.logout": "Đăng xuất",
    "hero.eyebrow": "Không gian làm việc",
    "hero.hello": "Xin chào",
    "hero.lead": "Tài khoản của bạn được cấp một Docker workspace riêng giới hạn 100 MB. Đăng nhập là dùng được ngay.",
    "hero.openStudio": "Mở Studio",
    "hero.gotoFiles": "Quản lý tệp",
    "hero.badge": "Đồng bộ & bảo mật",
    "state.loading": "Đang kết nối không gian làm việc…",
    "state.unauthorized": "Bạn chưa đăng nhập. Đang chuyển tới trang đăng nhập…",
    "state.admin": "Tài khoản quản trị không sử dụng Docker workspace. Vui lòng dùng cổng quản trị riêng.",
    "state.error": "Không thể tải không gian làm việc. Vui lòng thử lại.",
    "account.title": "Tài khoản",
    "account.username": "Tên đăng nhập",
    "account.email": "Email",
    "account.role": "Vai trò",
    "account.roleUser": "Người dùng",
    "account.eyebrow": "Hồ sơ",
    "account.active": "Đang hoạt động",
    "account.noEmail": "Chưa liên kết email",
    "workspace.eyebrow": "Môi trường",
    "workspace.title": "Docker workspace",
    "workspace.container": "Container",
    "workspace.image": "Image",
    "workspace.note": "Mỗi tài khoản thường có container Docker riêng và ổ đĩa tối đa 100 MB. Tài khoản quản trị không sử dụng Docker.",
    "workspace.quota": "Hạn mức lưu trữ",
    "workspace.poolNote": "Kho dùng chung 20 GB",
    "overview.files": "Tệp trong workspace",
    "overview.storage": "Dung lượng đã dùng",
    "overview.workspace": "Docker workspace",
    "overview.workspaceSub": "Môi trường riêng của bạn",
    "overview.notifications": "Thông báo chưa đọc",
    "overview.notificationsSub": "Cảnh báo hạn mức & hệ thống",
    "overview.studiosEyebrow": "Bộ công cụ",
    "overview.studiosTitle": "Bốn Studio của bạn",
    "overview.tipTitle": "Mẹo bảo mật",
    "overview.tipBody": "Mọi tệp bạn tải lên đều nằm trong container riêng. Hãy đăng xuất khi dùng máy chung và xóa các tệp không còn cần thiết để giữ hạn mức luôn thoáng.",
    "status.running": "đang chạy",
    "status.stopped": "đã dừng",
    "status.error": "lỗi",
    "status.provisioning": "đang khởi tạo",
    "studio.title": "Database Studio",
    "studio.open": "Mở Database Studio",
    "studio.note": "Thiết kế cơ sở dữ liệu, nhập/xuất SQL, vẽ ERD/MCD/MLD/MPD/Chen và lưu dự án ngay trong trình duyệt.",
    "studioDiagram.title": "Diagram Studio",
    "studioDiagram.open": "Mở Diagram Studio",
    "studioDiagram.note": "Vẽ flowchart, UML, sơ đồ mạng, BPMN, mind map, org chart và lưu/xuất ngay trong trình duyệt.",
    "studioVector.title": "Vector Studio",
    "studioVector.open": "Mở Vector Studio",
    "studioVector.note": "Thiết kế vector, chỉnh sửa SVG, ghép hình boolean, lớp, văn bản, gradient và xuất SVG/PNG/PDF ngay trong trình duyệt.",
    "studioChart.title": "Chart Studio",
    "studioChart.open": "Mở Chart Studio",
    "studioChart.note": "Làm sạch dữ liệu, tạo biểu đồ, dashboard KPI, thống kê và xuất ảnh, PDF, CSV, XLSX ngay trong trình duyệt.",
    "files.title": "Tệp trong workspace",
    "files.eyebrow": "Lưu trữ",
    "files.upload": "Tải tệp lên",
    "files.refresh": "Làm mới",
    "files.folderPlaceholder": "Tên thư mục mới",
    "files.mkdir": "Tạo thư mục",
    "files.colName": "Tên / đường dẫn",
    "files.colSize": "Kích thước",
    "files.colModified": "Cập nhật",
    "files.colActions": "Thao tác",
    "files.empty": "Workspace chưa có tệp nào.",
    "files.download": "Tải xuống",
    "files.delete": "Xóa",
    "files.confirmDelete": "Xóa khỏi workspace?",
    "files.uploading": "Đang tải tệp lên workspace…",
    "files.uploadSuccess": "Đã tải tệp lên workspace.",
    "files.uploadError": "Không thể tải tệp lên workspace.",
    "files.mkdirSuccess": "Đã tạo thư mục.",
    "files.mkdirError": "Không thể tạo thư mục.",
    "files.deleteSuccess": "Đã xóa khỏi workspace.",
    "files.deleteError": "Không thể xóa mục này.",
    "files.refreshing": "Đang làm mới danh sách tệp…",
    "files.loadError": "Không thể tải danh sách tệp.",
    "files.connectionError": "Không thể kết nối máy chủ. Vui lòng thử lại.",
    "files.directory": "Thư mục",
    "files.file": "Tệp",
    "notifications.title": "Thông báo",
    "notifications.eyebrow": "Hộp thư",
    "notifications.readAll": "Đánh dấu đã đọc tất cả",
    "notifications.markRead": "Đã đọc",
    "notifications.empty": "Chưa có thông báo nào.",
    "notifications.loadError": "Không thể tải thông báo.",
    "notifications.loaded": "Đã cập nhật thông báo.",
    "notifications.readError": "Không thể đánh dấu thông báo đã đọc.",
    "notifications.bellLabel": "Mở thông báo",
    "overview.quotaWarningTitle": "Dung lượng sắp đầy",
    "overview.quotaWarningBody": "Hãy xóa bớt tệp không cần thiết để tránh gián đoạn khi tải lên.",
    "overview.quotaCriticalTitle": "Dung lượng đã đầy",
    "overview.quotaCriticalBody": "Workspace đã chạm hạn mức. Hãy xóa bớt tệp để tiếp tục tải lên.",
    "auth.logoutError": "Không thể đăng xuất. Vui lòng thử lại."
  },
  en: {
    "nav.home": "Home",
    "nav.studio": "Database Studio",
    "nav.studioDiagram": "Diagram Studio",
    "nav.studioVector": "Vector Studio",
    "nav.studioChart": "Chart Studio",
    "nav.logout": "Sign out",
    "hero.eyebrow": "Workspace",
    "hero.hello": "Hello",
    "hero.lead": "Your account includes its own 100 MB Docker workspace. Sign in and start using it immediately.",
    "hero.openStudio": "Open a Studio",
    "hero.gotoFiles": "Manage files",
    "hero.badge": "Synced & secure",
    "state.loading": "Connecting to your workspace…",
    "state.unauthorized": "You are not signed in. Redirecting to sign in…",
    "state.admin": "Administrator accounts do not use Docker workspaces. Please use the separate admin portal.",
    "state.error": "Unable to load the workspace. Please try again.",
    "account.title": "Account",
    "account.username": "Username",
    "account.email": "Email",
    "account.role": "Role",
    "account.roleUser": "User",
    "account.eyebrow": "Profile",
    "account.active": "Active",
    "account.noEmail": "No email linked",
    "workspace.eyebrow": "Environment",
    "workspace.title": "Docker workspace",
    "workspace.container": "Container",
    "workspace.image": "Image",
    "workspace.note": "Each standard account gets an isolated Docker container and up to 100 MB of disk. Administrator accounts do not use Docker.",
    "workspace.quota": "Storage quota",
    "workspace.poolNote": "Shared 20 GB pool",
    "overview.files": "Workspace files",
    "overview.storage": "Storage used",
    "overview.workspace": "Docker workspace",
    "overview.workspaceSub": "Your private environment",
    "overview.notifications": "Unread notifications",
    "overview.notificationsSub": "Quota & system alerts",
    "overview.studiosEyebrow": "Toolkit",
    "overview.studiosTitle": "Your four Studios",
    "overview.tipTitle": "Security tip",
    "overview.tipBody": "Every uploaded file stays inside your private container. Sign out on shared computers and remove files you no longer need to keep your quota healthy.",
    "status.running": "running",
    "status.stopped": "stopped",
    "status.error": "error",
    "status.provisioning": "provisioning",
    "studio.title": "Database Studio",
    "studio.open": "Open Database Studio",
    "studio.note": "Design databases, import/export SQL, draw ERD/MCD/MLD/MPD/Chen diagrams, and save projects in your browser.",
    "studioDiagram.title": "Diagram Studio",
    "studioDiagram.open": "Open Diagram Studio",
    "studioDiagram.note": "Draw flowcharts, UML, network diagrams, BPMN, mind maps and org charts, then save and export directly in your browser.",
    "studioVector.title": "Vector Studio",
    "studioVector.open": "Open Vector Studio",
    "studioVector.note": "Design vector artwork, edit SVG, combine shapes with boolean ops, manage layers, text and gradients, then export SVG/PNG/PDF directly in your browser.",
    "studioChart.title": "Chart Studio",
    "studioChart.open": "Open Chart Studio",
    "studioChart.note": "Clean data, build charts and KPI dashboards, run statistics and export images, PDF, CSV and XLSX directly in your browser.",
    "files.title": "Workspace files",
    "files.eyebrow": "Storage",
    "files.upload": "Upload files",
    "files.refresh": "Refresh",
    "files.folderPlaceholder": "New folder name",
    "files.mkdir": "Create folder",
    "files.colName": "Name / path",
    "files.colSize": "Size",
    "files.colModified": "Modified",
    "files.colActions": "Actions",
    "files.empty": "This workspace has no files yet.",
    "files.download": "Download",
    "files.delete": "Delete",
    "files.confirmDelete": "Delete from workspace?",
    "files.uploading": "Uploading files to the workspace…",
    "files.uploadSuccess": "Files uploaded to the workspace.",
    "files.uploadError": "Unable to upload files to the workspace.",
    "files.mkdirSuccess": "Folder created.",
    "files.mkdirError": "Unable to create the folder.",
    "files.deleteSuccess": "Removed from the workspace.",
    "files.deleteError": "Unable to delete this item.",
    "files.refreshing": "Refreshing the file list…",
    "files.loadError": "Unable to load the file list.",
    "files.connectionError": "Unable to reach the server. Please try again.",
    "files.directory": "Folder",
    "files.file": "File",
    "notifications.title": "Notifications",
    "notifications.eyebrow": "Inbox",
    "notifications.readAll": "Mark all as read",
    "notifications.markRead": "Mark read",
    "notifications.empty": "No notifications yet.",
    "notifications.loadError": "Unable to load notifications.",
    "notifications.loaded": "Notifications updated.",
    "notifications.readError": "Unable to mark the notification as read.",
    "notifications.bellLabel": "Open notifications",
    "overview.quotaWarningTitle": "Storage is almost full",
    "overview.quotaWarningBody": "Remove files you no longer need to avoid upload interruptions.",
    "overview.quotaCriticalTitle": "Storage is full",
    "overview.quotaCriticalBody": "Your workspace reached its quota. Remove files before uploading more.",
    "auth.logoutError": "Unable to sign out. Please try again."
  }
};

let language = localStorage.getItem("usad_language") === "en" ? "en" : "vi";
let currentUser = null;
let currentWorkspace = null;

const elements = {
  loading: document.querySelector("#workspace-loading"),
  error: document.querySelector("#workspace-error"),
  content: document.querySelector("#workspace-content"),
  display: document.querySelector("#user-display"),
  username: document.querySelector("#account-username"),
  email: document.querySelector("#account-email"),
  role: document.querySelector("#account-role"),
  status: document.querySelector("#workspace-status"),
  container: document.querySelector("#workspace-container"),
  image: document.querySelector("#workspace-image"),
  usedLabel: document.querySelector("#workspace-used-label"),
  percent: document.querySelector("#workspace-percent"),
  quotaBar: document.querySelector("#quota-bar"),
  quotaFill: document.querySelector("#quota-fill"),
  lastError: document.querySelector("#workspace-last-error"),
  fileInput: document.querySelector("#file-input"),
  uploadButton: document.querySelector("#upload-button"),
  refreshButton: document.querySelector("#refresh-files"),
  mkdirForm: document.querySelector("#mkdir-form"),
  mkdirName: document.querySelector("#mkdir-name"),
  fileFeedback: document.querySelector("#file-feedback"),
  fileList: document.querySelector("#file-list"),
  fileEmpty: document.querySelector("#file-empty"),
  notificationsUnread: document.querySelector("#notifications-unread"),
  notificationsReadAll: document.querySelector("#notifications-read-all"),
  notificationsEmpty: document.querySelector("#notifications-empty"),
  notificationsList: document.querySelector("#notifications-list"),
  notificationsFeedback: document.querySelector("#notifications-feedback"),
  logoutButton: document.querySelector("#logout-button"),
  avatar: document.querySelector("#user-avatar"),
  overviewFilesCount: document.querySelector("#overview-files-count"),
  overviewFilesSize: document.querySelector("#overview-files-size"),
  overviewStorageUsed: document.querySelector("#overview-storage-used"),
  overviewStoragePercent: document.querySelector("#overview-storage-percent"),
  overviewWorkspaceStatus: document.querySelector("#overview-workspace-status"),
  overviewNotifications: document.querySelector("#overview-notifications"),
  quotaAlert: document.querySelector("#workspace-quota-alert"),
  quotaAlertTitle: document.querySelector("#workspace-quota-alert-title"),
  quotaAlertBody: document.querySelector("#workspace-quota-alert-body"),
  bellButton: document.querySelector("#user-bell"),
  bellCount: document.querySelector("#user-bell-count"),
  bellPopover: document.querySelector("#user-bell-popover"),
  bellList: document.querySelector("#user-bell-list"),
  bellReadAll: document.querySelector("#user-bell-read-all")
};

function t(key) {
  return (translations[language] && translations[language][key]) || key;
}

function applyLanguage(nextLanguage) {
  language = nextLanguage === "en" ? "en" : "vi";
  localStorage.setItem("usad_language", language);
  document.documentElement.lang = language;
  document.title = language === "en" ? "Workspace | USaD" : "Không gian làm việc | USaD";
  document.querySelectorAll("[data-language]").forEach((button) => {
    const selected = button.dataset.language === language;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute("placeholder", t(element.dataset.i18nPlaceholder));
  });
  if (currentUser) renderUser();
  if (currentWorkspace) renderWorkspace(currentWorkspace);
  if (elements.bellButton) elements.bellButton.setAttribute("aria-label", t("notifications.bellLabel"));
}

function applyTheme(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  if (themeManager) {
    themeManager.apply(nextTheme, { persist: true });
    return;
  }
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem("usad_theme", nextTheme);
  document.querySelectorAll("button[data-theme]").forEach((button) => {
    const selected = button.dataset.theme === nextTheme;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function formatBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  if (value < KB) return `${value} B`;
  if (value < MB) return `${Math.ceil(value / KB)} KB`;
  if (value < GB) return `${(value / MB).toFixed(1)} MB`;
  return `${(value / GB).toFixed(2)} GB`;
}

function formatDate(milliseconds) {
  if (!milliseconds) return "—";
  try {
    return new Intl.DateTimeFormat(language === "en" ? "en-US" : "vi-VN", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(milliseconds));
  } catch {
    return new Date(milliseconds).toLocaleString();
  }
}

async function api(path, options = {}) {
  const init = {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: { ...(options.headers || {}) }
  };
  if (options.json !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.json);
  } else if (options.body !== undefined) {
    init.headers["Content-Type"] = "application/octet-stream";
    init.body = options.body;
  }
  const response = await fetch(`/api${path}`, init);
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { ok: response.ok, status: response.status, payload };
}

function redirectToLogin() {
  const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  window.location.replace(`/auth.html?next=${next}`);
}

function showError(message) {
  elements.loading.hidden = true;
  elements.content.hidden = true;
  elements.error.hidden = false;
  elements.error.textContent = message;
}

function setFileFeedback(kind, message) {
  elements.fileFeedback.dataset.kind = kind;
  elements.fileFeedback.textContent = message;
}

function initialsFor(name) {
  const parts = String(name || "US").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "US";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function renderUser() {
  if (!currentUser) return;
  const displayName = currentUser.displayName || currentUser.username;
  elements.display.textContent = displayName;
  if (elements.avatar) elements.avatar.textContent = initialsFor(displayName);
  elements.username.textContent = currentUser.username;
  const email = String(currentUser.email || "");
  elements.email.textContent = email.endsWith("@oauth.usad.local") ? t("account.noEmail") : email;
  elements.role.textContent = t("account.roleUser");
}

function renderWorkspace(workspace) {
  if (!workspace || !workspace.usesDocker) return;
  currentWorkspace = workspace;
  const status = workspace.status || "stopped";
  const translatedStatus = t(`status.${status}`);
  elements.status.textContent = translatedStatus === `status.${status}` ? status : translatedStatus;
  elements.status.className = `badge ${status}`;
  elements.container.textContent = workspace.containerName || "—";
  elements.image.textContent = workspace.image || "—";
  const used = Number(workspace.usedBytes) || 0;
  const quota = Number(workspace.quotaBytes) || 0;
  elements.usedLabel.textContent = `${formatBytes(used)} / ${formatBytes(quota)}`;
  const percent = Math.max(0, Math.min(100, Number(workspace.usedPercent) || 0));
  elements.percent.textContent = `${percent}%`;
  elements.quotaFill.style.width = `${percent}%`;
  elements.quotaBar.setAttribute("aria-valuenow", String(Math.round(percent)));
  elements.quotaBar.classList.toggle("is-warning", percent >= 80 && percent < 100);
  elements.quotaBar.classList.toggle("is-full", percent >= 100);
  if (elements.overviewStorageUsed) elements.overviewStorageUsed.textContent = formatBytes(used);
  if (elements.overviewStoragePercent) {
    elements.overviewStoragePercent.textContent = `${percent}% / ${formatBytes(quota)}`;
  }
  if (elements.overviewWorkspaceStatus) {
    elements.overviewWorkspaceStatus.textContent = elements.status.textContent;
    elements.overviewWorkspaceStatus.dataset.status = status;
  }
  if (elements.quotaAlert) {
    const warn = percent >= 80;
    elements.quotaAlert.hidden = !warn;
    elements.quotaAlert.classList.toggle("is-critical", percent >= 100);
    if (warn) {
      elements.quotaAlertTitle.textContent = `${percent >= 100 ? t("overview.quotaCriticalTitle") : t("overview.quotaWarningTitle")} (${percent}%)`;
      elements.quotaAlertBody.textContent = `${percent >= 100 ? t("overview.quotaCriticalBody") : t("overview.quotaWarningBody")} ${formatBytes(used)} / ${formatBytes(quota)}.`;
    }
  }
  if (workspace.lastError) {
    elements.lastError.hidden = false;
    elements.lastError.textContent = workspace.lastError;
  } else {
    elements.lastError.hidden = true;
    elements.lastError.textContent = "";
  }
}

function renderFiles(files) {
  elements.fileList.replaceChildren();
  elements.fileEmpty.hidden = files.length > 0;
  const totalBytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  if (elements.overviewFilesCount) elements.overviewFilesCount.textContent = String(files.length);
  if (elements.overviewFilesSize) elements.overviewFilesSize.textContent = formatBytes(totalBytes);
  for (const file of files) {
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    const nameLine = document.createElement("span");
    nameLine.className = "file-name";
    nameLine.textContent = `${file.kind === "directory" ? "📁" : "📄"} ${file.name}`;
    nameCell.appendChild(nameLine);
    if (file.path !== file.name) {
      const pathLine = document.createElement("span");
      pathLine.className = "file-path";
      pathLine.textContent = file.path;
      nameCell.appendChild(pathLine);
    }
    row.appendChild(nameCell);

    const sizeCell = document.createElement("td");
    sizeCell.className = "file-size";
    sizeCell.textContent = file.kind === "directory" ? "—" : formatBytes(file.size);
    row.appendChild(sizeCell);

    const dateCell = document.createElement("td");
    dateCell.className = "file-date";
    dateCell.textContent = formatDate(file.modifiedAt);
    row.appendChild(dateCell);

    const actionCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "actions";
    if (file.kind !== "directory") {
      const download = document.createElement("a");
      download.className = "ghost-button mini-button";
      download.href = `/api/workspace/file?path=${encodeURIComponent(file.path)}`;
      download.textContent = t("files.download");
      download.setAttribute("download", file.name);
      actions.appendChild(download);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger-button mini-button";
    remove.textContent = t("files.delete");
    remove.addEventListener("click", () => deleteEntry(file.path));
    actions.appendChild(remove);
    actionCell.appendChild(actions);
    row.appendChild(actionCell);
    elements.fileList.appendChild(row);
  }
}

async function loadFiles({ quiet = false } = {}) {
  if (!quiet) setFileFeedback("info", t("files.refreshing"));
  try {
    const result = await api("/workspace/files");
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok) {
      setFileFeedback("error", (result.payload && result.payload.message) || t("files.loadError"));
      return;
    }
    if (result.payload && result.payload.workspace) renderWorkspace(result.payload.workspace);
    renderFiles((result.payload && result.payload.files) || []);
    setFileFeedback("info", "");
  } catch {
    setFileFeedback("error", t("files.connectionError"));
  }
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  elements.uploadButton.disabled = true;
  setFileFeedback("info", t("files.uploading"));
  try {
    for (const file of files) {
      const result = await api(`/workspace/file?path=${encodeURIComponent(file.name)}`, {
        method: "PUT",
        body: file
      });
      if (result.status === 401) {
        redirectToLogin();
        return;
      }
      if (!result.ok) {
        setFileFeedback("error", (result.payload && result.payload.message) || t("files.uploadError"));
        await loadFiles({ quiet: true });
        await loadNotifications({ quiet: true });
        return;
      }
      if (result.payload && result.payload.workspace) renderWorkspace(result.payload.workspace);
    }
    await loadFiles({ quiet: true });
    await loadNotifications({ quiet: true });
    setFileFeedback("success", t("files.uploadSuccess"));
  } catch {
    setFileFeedback("error", t("files.connectionError"));
  } finally {
    elements.uploadButton.disabled = false;
    elements.fileInput.value = "";
  }
}

function renderBellNotifications(notifications, unreadCount) {
  const unread = Number(unreadCount) || 0;
  if (elements.bellCount) {
    elements.bellCount.hidden = unread === 0;
    elements.bellCount.textContent = String(unread > 99 ? "99+" : unread);
  }
  if (!elements.bellList) return;
  elements.bellList.replaceChildren();
  if (!notifications.length) {
    const empty = document.createElement("p");
    empty.className = "dash-muted small";
    empty.textContent = t("notifications.empty");
    elements.bellList.appendChild(empty);
    return;
  }
  for (const item of notifications.slice(0, 6)) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `user-bell-item${item.readAt ? "" : " is-unread"}`;
    const title = document.createElement("strong");
    title.textContent = item.title || item.typeCode || "USaD";
    row.appendChild(title);
    const body = document.createElement("p");
    body.textContent = item.body || "";
    row.appendChild(body);
    const meta = document.createElement("small");
    meta.textContent = item.createdAt ? formatDate(item.createdAt) : "";
    row.appendChild(meta);
    row.addEventListener("click", () => {
      if (!item.readAt) markNotificationRead(item.notificationId);
      window.location.hash = "#notifications-card";
    });
    elements.bellList.appendChild(row);
  }
}

function renderNotifications(notifications, unreadCount) {
  renderBellNotifications(notifications, unreadCount);
  if (!elements.notificationsList) return;
  elements.notificationsList.replaceChildren();
  const unread = Number(unreadCount) || 0;
  elements.notificationsUnread.textContent = String(unread);
  if (elements.overviewNotifications) elements.overviewNotifications.textContent = String(unread);
  elements.notificationsEmpty.hidden = notifications.length > 0;
  for (const item of notifications) {
    const row = document.createElement("li");
    row.className = `notification-item${item.readAt ? " is-read" : ""}`;
    const title = document.createElement("strong");
    title.textContent = item.title || item.typeCode || "USaD";
    row.appendChild(title);
    const body = document.createElement("p");
    body.className = "dash-muted small";
    body.textContent = item.body || "";
    row.appendChild(body);
    const meta = document.createElement("span");
    meta.className = "notification-meta";
    meta.textContent = item.createdAt ? formatDate(item.createdAt) : "";
    row.appendChild(meta);
    if (!item.readAt) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ghost-button mini-button";
      button.textContent = t("notifications.markRead");
      button.addEventListener("click", () => markNotificationRead(item.notificationId));
      row.appendChild(button);
    }
    elements.notificationsList.appendChild(row);
  }
}

async function loadNotifications({ quiet = false } = {}) {
  if (!elements.notificationsList) return;
  try {
    const result = await api("/notifications");
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok || !result.payload) {
      if (!quiet && elements.notificationsFeedback) {
        elements.notificationsFeedback.dataset.kind = "error";
        elements.notificationsFeedback.textContent = t("notifications.loadError");
      }
      return;
    }
    renderNotifications(result.payload.notifications || [], result.payload.unreadCount || 0);
  } catch {
    if (!quiet && elements.notificationsFeedback) {
      elements.notificationsFeedback.dataset.kind = "error";
      elements.notificationsFeedback.textContent = t("notifications.loadError");
    }
  }
}

async function markNotificationRead(notificationId) {
  try {
    const result = await api("/notifications/read", {
      method: "POST",
      json: { notificationId }
    });
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok) {
      elements.notificationsFeedback.dataset.kind = "error";
      elements.notificationsFeedback.textContent = t("notifications.readError");
      return;
    }
    await loadNotifications({ quiet: true });
  } catch {
    elements.notificationsFeedback.dataset.kind = "error";
    elements.notificationsFeedback.textContent = t("notifications.readError");
  }
}

async function deleteEntry(path) {
  if (!window.confirm(`${t("files.confirmDelete")} ${path}`)) return;
  try {
    const result = await api(`/workspace/file?path=${encodeURIComponent(path)}`, { method: "DELETE" });
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok) {
      setFileFeedback("error", (result.payload && result.payload.message) || t("files.deleteError"));
      return;
    }
    if (result.payload && result.payload.workspace) renderWorkspace(result.payload.workspace);
    await loadFiles({ quiet: true });
    await loadNotifications({ quiet: true });
    setFileFeedback("success", t("files.deleteSuccess"));
  } catch {
    setFileFeedback("error", t("files.connectionError"));
  }
}

async function initialize() {
  applyTheme(localStorage.getItem("usad_theme") === "dark" ? "dark" : "light");
  applyLanguage(language);
  try {
    const result = await api("/workspace");
    if (result.status === 401) {
      showError(t("state.unauthorized"));
      redirectToLogin();
      return;
    }
    if (result.status === 403) {
      showError(t("state.admin"));
      return;
    }
    if (!result.ok || !result.payload) {
      showError((result.payload && result.payload.message) || t("state.error"));
      return;
    }
    currentUser = result.payload.user;
    renderUser();
    if (!result.payload.workspace || !result.payload.workspace.usesDocker) {
      showError(t("state.admin"));
      return;
    }
    elements.loading.hidden = true;
    elements.content.hidden = false;
    renderWorkspace(result.payload.workspace);
    await loadFiles({ quiet: true });
    await loadNotifications({ quiet: true });
  } catch {
    showError(t("files.connectionError"));
  }
}

document.querySelectorAll("[data-language]").forEach((button) => {
  button.addEventListener("click", () => applyLanguage(button.dataset.language));
});
if (!themeManager) {
  document.querySelectorAll("button[data-theme]").forEach((button) => {
    button.addEventListener("click", () => applyTheme(button.dataset.theme));
  });
}

elements.uploadButton.addEventListener("click", () => elements.fileInput.click());
elements.fileInput.addEventListener("change", () => uploadFiles(elements.fileInput.files));
elements.refreshButton.addEventListener("click", () => loadFiles());
async function markAllNotificationsRead() {
  try {
    const result = await api("/notifications/read-all", { method: "POST", json: {} });
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok) {
      if (elements.notificationsFeedback) {
        elements.notificationsFeedback.dataset.kind = "error";
        elements.notificationsFeedback.textContent = t("notifications.readError");
      }
      return;
    }
    await loadNotifications({ quiet: true });
  } catch {
    if (elements.notificationsFeedback) {
      elements.notificationsFeedback.dataset.kind = "error";
      elements.notificationsFeedback.textContent = t("notifications.readError");
    }
  }
}

if (elements.notificationsReadAll) elements.notificationsReadAll.addEventListener("click", markAllNotificationsRead);
if (elements.bellReadAll) elements.bellReadAll.addEventListener("click", markAllNotificationsRead);
if (elements.bellButton) {
  elements.bellButton.addEventListener("click", () => {
    const willOpen = elements.bellPopover.hidden;
    elements.bellPopover.hidden = !willOpen;
    elements.bellButton.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) loadNotifications({ quiet: true });
  });
  document.addEventListener("click", (event) => {
    const wrap = document.querySelector("#user-bell-wrap");
    if (wrap && !wrap.contains(event.target)) {
      elements.bellPopover.hidden = true;
      elements.bellButton.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !elements.bellPopover.hidden) {
      elements.bellPopover.hidden = true;
      elements.bellButton.setAttribute("aria-expanded", "false");
    }
  });
}

elements.mkdirForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = elements.mkdirName.value.trim();
  if (!name) return;
  try {
    const result = await api("/workspace/mkdir", { method: "POST", json: { path: name } });
    if (result.status === 401) {
      redirectToLogin();
      return;
    }
    if (!result.ok) {
      setFileFeedback("error", (result.payload && result.payload.message) || t("files.mkdirError"));
      return;
    }
    elements.mkdirName.value = "";
    if (result.payload && result.payload.workspace) renderWorkspace(result.payload.workspace);
    await loadFiles({ quiet: true });
    await loadNotifications({ quiet: true });
    setFileFeedback("success", t("files.mkdirSuccess"));
  } catch {
    setFileFeedback("error", t("files.connectionError"));
  }
});

elements.logoutButton.addEventListener("click", async () => {
  try {
    await api("/auth/logout", { method: "POST" });
  } catch {
    setFileFeedback("error", t("auth.logoutError"));
    return;
  }
  window.location.assign("/auth.html");
});

initialize();
window.setInterval(() => {
  if (!document.hidden && currentUser) loadNotifications({ quiet: true });
}, 60000);
