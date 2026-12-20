"use strict";

// Per-user Docker workspace service.
// - Every non-admin account gets one isolated container and one ext4 volume
//   image (`user-<id>.img`) sized to its per-account quota, mounted through a
//   stable loop symlink.
// - All per-account quotas are carved from one shared 20 GB pool
//   (USAD_WORKSPACE_TOTAL_GB) and checked at provisioning/quota-change time.
// - Usage alerts are emitted at 70/80/90/100 percent via notification-service.
// - Admin accounts never receive Docker containers.
// - All file operations are executed inside the user's container via `docker exec`.
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { config } = require("./config");
const db = require("./db");
const { ServiceError } = require("./errors");
const notificationService = require("./notification-service");

const execFileAsync = promisify(execFile);
const ADMIN_ROLES = new Set(["admin", "super_admin"]);
const MKFS_BIN = process.env.USAD_MKFS_BIN || "/usr/sbin/mkfs.ext4";
const LOSETUP_BIN = process.env.USAD_LOSETUP_BIN || "/usr/sbin/losetup";
const E2FSCK_BIN = process.env.USAD_E2FSCK_BIN || "/usr/sbin/e2fsck";
const RESIZE2FS_BIN = process.env.USAD_RESIZE2FS_BIN || "/usr/sbin/resize2fs";
const FINDMNT_BIN = process.env.USAD_FINDMNT_BIN || "/usr/bin/findmnt";
const UMOUNT_BIN = process.env.USAD_UMOUNT_BIN || "/usr/bin/umount";
const MIN_QUOTA_BYTES = 16 * 1024 * 1024;
const locks = new Map();

function hasAdminRole(roles) {
  return Array.isArray(roles) && roles.some((role) => ADMIN_ROLES.has(role));
}

function runDocker(args, options = {}) {
  const timeoutMs = options.timeoutMs || 30000;
  const maxBuffer = options.maxBuffer || 32 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(config.workspace.dockerBin, args, { stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      reject(error);
      return;
    }
    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let overflowed = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxBuffer) {
        overflowed = true;
        child.kill("SIGKILL");
        return;
      }
      stdoutChunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= 1024 * 1024) stderrChunks.push(chunk);
    });
    child.stdin.on("error", () => {});
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks);
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (timedOut) {
        const error = new Error("Docker command timed out");
        error.code = "ETIMEDOUT";
        error.stderr = stderr;
        reject(error);
        return;
      }
      if (overflowed) {
        const error = new Error("Docker command output exceeded the limit");
        error.code = "EOVERFLOW";
        error.stderr = stderr;
        reject(error);
        return;
      }
      if (code !== 0) {
        const error = new Error(`Docker command exited with code ${code}`);
        error.code = code;
        error.stderr = stderr;
        error.stdout = stdout.toString("utf8");
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
    if (options.input !== undefined && options.input !== null) {
      child.stdin.end(options.input);
    } else {
      child.stdin.end();
    }
  });
}

async function runDockerText(args, options = {}) {
  const result = await runDocker(args, options);
  return result.stdout.toString("utf8").trim();
}

function dockerUnavailable(error) {
  const message = error && error.stderr ? error.stderr.trim() : error && error.message;
  if (message) console.error("[usad-backend] Docker error:", message.slice(0, 500));
  return new ServiceError(
    503,
    "workspace_unavailable",
    "Không thể truy cập workspace Docker lúc này. Vui lòng thử lại sau."
  );
}

async function dockerCommandAvailable() {
  if (!config.workspace.enabled) return false;
  try {
    await execFileAsync(config.workspace.dockerBin, ["version", "--format", "{{.Server.Version}}"], {
      timeout: 5000
    });
    return true;
  } catch {
    return false;
  }
}

async function imageAvailable() {
  try {
    await execFileAsync(config.workspace.dockerBin, ["image", "inspect", config.workspace.image], {
      timeout: 5000
    });
    return true;
  } catch {
    return false;
  }
}

async function runtimeStatus() {
  const available = await dockerCommandAvailable();
  return {
    enabled: config.workspace.enabled,
    available,
    image: config.workspace.image,
    imagePresent: available ? await imageAvailable() : false,
    quotaBytes: config.workspace.quotaBytes,
    totalQuotaBytes: config.workspace.totalQuotaBytes,
    quotaAlertThresholds: config.workspace.quotaAlertThresholds,
    memoryLimit: config.workspace.memoryLimit
  };
}

function normalizeRelativePath(raw, { allowEmpty = false } = {}) {
  if (raw === undefined || raw === null) {
    if (allowEmpty) return "";
    throw new ServiceError(400, "invalid_path", "Thiếu đường dẫn tệp.");
  }
  const value = String(raw);
  if (!value) {
    if (allowEmpty) return "";
    throw new ServiceError(400, "invalid_path", "Thiếu đường dẫn tệp.");
  }
  if (value.startsWith("/") || value.startsWith("\\") || value.includes("\\")) {
    throw new ServiceError(400, "invalid_path", "Đường dẫn phải là đường dẫn tương đối.");
  }
  if (/[\u0000-\u001f\u007f]/.test(value) || value.includes("|")) {
    throw new ServiceError(400, "invalid_path", "Đường dẫn chứa ký tự không được phép.");
  }
  if (value.length > 240) {
    throw new ServiceError(400, "invalid_path", "Đường dẫn quá dài.");
  }
  const segments = value.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || segment.length > 100) {
      throw new ServiceError(400, "invalid_path", "Đường dẫn không hợp lệ.");
    }
  }
  return segments.join("/");
}

async function rolesForUser(userId) {
  const rows = await db.query(
    "SELECT role_code FROM user_roles WHERE user_id = ? AND revoked_at IS NULL",
    [userId]
  );
  return rows.map((row) => row.role_code);
}

function workspacePaths(userId) {
  const root = config.workspace.rootDir;
  return {
    containerName: `${config.workspace.containerPrefix}${userId}`,
    volumeName: `${config.workspace.volumePrefix}${userId}`,
    imagePath: path.join(root, `user-${userId}.img`),
    loopSymlinkPath: path.join(root, `user-${userId}.loop`)
  };
}

async function allocatedQuotaBytesExcluding(userId) {
  const rows = await db.query(
    "SELECT COALESCE(SUM(quota_bytes), 0) AS allocated FROM user_workspaces WHERE user_id <> ?",
    [Number(userId) || 0]
  );
  return Number(rows[0].allocated) || 0;
}

async function assertPoolCapacity(userId, quotaBytes) {
  const allocated = await allocatedQuotaBytesExcluding(userId);
  const total = config.workspace.totalQuotaBytes;
  if (allocated + quotaBytes > total) {
    throw new ServiceError(
      507,
      "storage_pool_exceeded",
      `Tổng hạn mức lưu trữ dùng chung ${Math.round(total / (1024 * 1024 * 1024))} GB không đủ. Hãy giảm hạn mức của tài khoản khác trước.`
    );
  }
}

async function getOrCreateWorkspaceRow(userId, quotaOverrideBytes = null) {
  const existing = await db.query("SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1", [userId]);
  if (existing.length) return existing[0];
  const quotaBytes = quotaOverrideBytes || config.workspace.quotaBytes;
  await assertPoolCapacity(userId, quotaBytes);
  const paths = workspacePaths(userId);
  await db.query(
    `INSERT INTO user_workspaces
       (user_id, container_name, volume_name, volume_image_path, loop_symlink_path, quota_bytes, status)
     VALUES (?, ?, ?, ?, ?, ?, 'provisioning')
     ON DUPLICATE KEY UPDATE user_id = user_id`,
    [
      userId,
      paths.containerName,
      paths.volumeName,
      paths.imagePath,
      paths.loopSymlinkPath,
      quotaBytes
    ]
  );
  const rows = await db.query("SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1", [userId]);
  return rows[0];
}

async function updateWorkspaceRow(userId, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const assignments = keys.map((key) => `${key} = ?`).join(", ");
  await db.query(`UPDATE user_workspaces SET ${assignments} WHERE user_id = ?`, [
    ...keys.map((key) => fields[key]),
    userId
  ]);
}

async function findLoopDevice(imagePath) {
  try {
    const { stdout } = await execFileAsync(LOSETUP_BIN, ["-j", imagePath], { timeout: 10000 });
    const match = stdout.match(/^(\/dev\/loop\d+):/m);
    return match ? match[1] : null;
  } catch (error) {
    const stdout = error && error.stdout ? String(error.stdout) : "";
    const match = stdout.match(/^(\/dev\/loop\d+):/m);
    return match ? match[1] : null;
  }
}

async function ensureWorkspaceImage(row) {
  const imagePath = row.volume_image_path;
  let stat = null;
  try {
    stat = await fsp.stat(imagePath);
  } catch {
    stat = null;
  }
  if (!stat) {
    await fsp.mkdir(path.dirname(imagePath), { recursive: true, mode: 0o700 });
    const handle = await fsp.open(imagePath, "w");
    try {
      await handle.truncate(Number(row.quota_bytes));
    } finally {
      await handle.close();
    }
    await execFileAsync(
      MKFS_BIN,
      ["-F", "-q", "-m", "0", "-N", "512", "-E", "root_owner=1000:1000", imagePath],
      { timeout: 30000 }
    );
  }

  let loopDevice = await findLoopDevice(imagePath);
  if (!loopDevice) {
    const { stdout } = await execFileAsync(LOSETUP_BIN, ["--find", "--show", imagePath], {
      timeout: 10000
    });
    loopDevice = stdout.trim();
  }
  if (!/^\/dev\/loop\d+$/.test(loopDevice)) {
    throw new Error("No loop device available for workspace image");
  }
  await fsp.mkdir(path.dirname(row.loop_symlink_path), { recursive: true, mode: 0o700 });
  await fsp.rm(row.loop_symlink_path, { force: true });
  await fsp.symlink(loopDevice, row.loop_symlink_path);
  return loopDevice;
}

async function inspectVolume(volumeName) {
  try {
    const output = await runDockerText(["volume", "inspect", volumeName], { timeoutMs: 10000 });
    const parsed = JSON.parse(output);
    return Array.isArray(parsed) && parsed.length ? parsed[0] : null;
  } catch (error) {
    if (/no such volume/i.test(error.stderr || error.message || "")) return null;
    throw error;
  }
}

async function ensureWorkspaceVolume(row) {
  const existing = await inspectVolume(row.volume_name);
  if (existing) {
    const options = existing.Options || {};
    if (options.device !== row.loop_symlink_path || options.type !== "ext4") {
      throw new Error(
        `Volume ${row.volume_name} has unexpected backing options; expected ext4 at ${row.loop_symlink_path}`
      );
    }
    return;
  }
  await runDockerText(
    [
      "volume",
      "create",
      "--driver",
      "local",
      "--label",
      "usad.workspace=true",
      "--label",
      `usad.user_id=${row.user_id}`,
      "--opt",
      "type=ext4",
      "--opt",
      `device=${row.loop_symlink_path}`,
      "--opt",
      "o=rw",
      row.volume_name
    ],
    { timeoutMs: 15000 }
  );
}

async function inspectContainer(containerName) {
  try {
    const output = await runDockerText(
      ["inspect", "-f", "{{.State.Status}}|{{.Id}}|{{.State.Running}}", containerName],
      { timeoutMs: 10000 }
    );
    const [status, containerId, running] = output.split("|");
    return { exists: true, status, containerId, running: running === "true" };
  } catch (error) {
    if (/no such (object|container)/i.test(error.stderr || error.message || "")) {
      return { exists: false, status: "missing", containerId: null, running: false };
    }
    throw error;
  }
}

function containerRunArgs(row) {
  return [
    "run",
    "-d",
    "--name",
    row.container_name,
    "--hostname",
    `workspace-${row.user_id}`,
    "--label",
    "usad.workspace=true",
    "--label",
    `usad.user_id=${row.user_id}`,
    "--network",
    "none",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=8m",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "64",
    "--memory",
    config.workspace.memoryLimit,
    "--memory-swap",
    config.workspace.memoryLimit,
    "--cpus",
    config.workspace.cpus,
    "--ulimit",
    "nofile=256:256",
    "--user",
    "1000:1000",
    "--mount",
    `type=volume,source=${row.volume_name},target=/workspace`,
    "--restart",
    "no",
    config.workspace.image
  ];
}

async function waitForContainerRunning(containerName) {
  const deadline = Date.now() + config.workspace.startupTimeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await inspectContainer(containerName);
    if (last.exists && last.running) return last;
    if (last.exists && ["exited", "dead", "removing"].includes(last.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  let logs = "";
  try {
    logs = await runDockerText(["logs", "--tail", "20", containerName], { timeoutMs: 5000 });
  } catch {
    logs = "";
  }
  throw new Error(
    `Workspace container ${containerName} did not stay running (${last ? last.status : "unknown"})${logs ? `: ${logs}` : ""}`
  );
}

async function ensureContainer(row) {
  let state = await inspectContainer(row.container_name);
  if (state.exists) {
    if (!state.running) {
      await runDockerText(["start", row.container_name], {
        timeoutMs: config.workspace.startupTimeoutMs
      });
      state = await waitForContainerRunning(row.container_name);
    }
    return state;
  }
  await runDocker(containerRunArgs(row), { timeoutMs: config.workspace.startupTimeoutMs });
  return waitForContainerRunning(row.container_name);
}

async function ensureWorkspaceLocked(userId) {
  const row = await getOrCreateWorkspaceRow(userId);
  await updateWorkspaceRow(userId, { status: "provisioning", last_error: null });
  try {
    if (!config.workspace.enabled) {
      throw new ServiceError(503, "workspace_disabled", "Docker workspace đang bị tắt.");
    }
    if (!(await imageAvailable())) {
      throw new ServiceError(
        503,
        "workspace_image_missing",
        "Docker image workspace chưa được build trên máy chủ."
      );
    }
    await ensureWorkspaceImage(row);
    await ensureWorkspaceVolume(row);
    const state = await ensureContainer(row);
    await updateWorkspaceRow(userId, {
      status: "running",
      container_id: state.containerId ? String(state.containerId).slice(0, 64) : null,
      last_started_at: new Date(),
      last_error: null
    });
    row.status = "running";
    row.last_error = null;
    row.container_id = state.containerId ? String(state.containerId).slice(0, 64) : null;
    return { usesDocker: true, row, state };
  } catch (error) {
    await updateWorkspaceRow(userId, {
      status: "error",
      last_error: String(error.message || error).slice(0, 500)
    }).catch(() => {});
    if (error instanceof ServiceError) throw error;
    throw dockerUnavailable(error);
  }
}

async function ensureWorkspace(userId, roles = null) {
  const actualRoles = Array.isArray(roles) ? roles : await rolesForUser(userId);
  if (hasAdminRole(actualRoles)) {
    // Admin manages accounts and workspaces but never receives a Docker container.
    return { usesDocker: false, isAdmin: true };
  }
  if (locks.has(userId)) return locks.get(userId);
  const task = ensureWorkspaceLocked(userId).finally(() => locks.delete(userId));
  locks.set(userId, task);
  return task;
}

async function workspaceUsedBytes(row) {
  try {
    const output = await runDockerText(
      ["exec", row.container_name, "sh", "-c", "du -sk /workspace 2>/dev/null | awk '{print $1}'"],
      { timeoutMs: 10000 }
    );
    const kilobytes = Number.parseInt(output, 10);
    return Number.isFinite(kilobytes) && kilobytes > 0 ? kilobytes * 1024 : 0;
  } catch {
    return 0;
  }
}

function publicWorkspaceInfo(row, state, usedBytes) {
  const quotaBytes = Number(row.quota_bytes);
  const used = Math.max(0, Number(usedBytes) || 0);
  return {
    usesDocker: true,
    containerName: row.container_name,
    image: config.workspace.image,
    status: state && state.running ? "running" : row.status === "error" ? "error" : "stopped",
    running: Boolean(state && state.running),
    quotaBytes,
    usedBytes: used,
    freeBytes: Math.max(0, quotaBytes - used),
    usedPercent: quotaBytes > 0 ? Math.min(100, Math.round((used / quotaBytes) * 1000) / 10) : 0,
    alertLevel: notificationService.alertLevelForPercent(
      quotaBytes > 0 ? Math.min(100, (used / quotaBytes) * 100) : 0
    ),
    quotaAlertThresholds: config.workspace.quotaAlertThresholds,
    memoryLimit: config.workspace.memoryLimit,
    lastError: row.last_error || null
  };
}

async function getWorkspaceInfo(userId, roles = null) {
  const ensured = await ensureWorkspace(userId, roles);
  if (!ensured.usesDocker) {
    return {
      usesDocker: false,
      isAdmin: true,
      quotaBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
      usedPercent: 0,
      status: "not_applicable",
      note: "Tài khoản quản trị không sử dụng Docker workspace."
    };
  }
  const used = await workspaceUsedBytes(ensured.row);
  return publicWorkspaceInfo(ensured.row, ensured.state, used);
}

async function ensureRunningForUser(userId, roles = null) {
  const ensured = await ensureWorkspace(userId, roles);
  if (!ensured.usesDocker) {
    throw new ServiceError(
      403,
      "admin_no_workspace",
      "Tài khoản quản trị không sử dụng Docker workspace."
    );
  }
  return ensured;
}

async function execWorkspace(containerName, script, args = [], options = {}) {
  return runDocker(["exec", "-i", containerName, "sh", "-c", script, "sh", ...args], {
    timeoutMs: options.timeoutMs || 30000,
    input: options.input,
    maxBuffer: options.maxBuffer
  });
}

async function statWorkspaceEntry(row, relPath) {
  const script = [
    'p="/workspace/$1"',
    'if [ ! -e "$p" ]; then printf "missing\\n"; exit 0; fi',
    'if [ -d "$p" ]; then t=directory; else t=file; fi',
    'printf "%s|%s|%s\\n" "$t" "$(stat -c %s "$p" 2>/dev/null || echo 0)" "$(stat -c %Y "$p" 2>/dev/null || echo 0)"'
  ].join("; ");
  const { stdout } = await execWorkspace(row.container_name, script, [relPath], { timeoutMs: 10000 });
  const line = stdout.toString("utf8").trim();
  if (!line || line === "missing") return null;
  const [type, size, modified] = line.split("|");
  return {
    type: type === "directory" ? "directory" : "file",
    size: Number.parseInt(size, 10) || 0,
    modifiedAt: (Number.parseInt(modified, 10) || 0) * 1000
  };
}

const LIST_SCRIPT = [
  "cd /workspace || exit 1",
  "find . -mindepth 1 -maxdepth 8 -path ./lost+found -prune -o -exec sh -c '",
  "for p in \"$@\"; do",
  "  rel=${p#./}",
  "  [ -z \"$rel\" ] && continue",
  "  if [ -d \"$p\" ] && [ ! -L \"$p\" ]; then kind=d; else kind=f; fi",
  "  size=$(stat -c %s \"$p\" 2>/dev/null || echo 0)",
  "  mtime=$(stat -c %Y \"$p\" 2>/dev/null || echo 0)",
  "  printf \"%s\\t%s\\t%s\\t%s\\n\" \"$kind\" \"$size\" \"$mtime\" \"$rel\"",
  "done",
  "' sh {} +"
].join("\n");

async function listWorkspaceFiles(userId, roles = null) {
  const ensured = await ensureRunningForUser(userId, roles);
  let output;
  try {
    const result = await execWorkspace(ensured.row.container_name, LIST_SCRIPT, [], {
      timeoutMs: 20000
    });
    output = result.stdout.toString("utf8");
  } catch (error) {
    throw dockerUnavailable(error);
  }
  const files = [];
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    const [kind, size, mtime, ...rest] = line.split("\t");
    const filePath = rest.join("\t");
    if (!filePath) continue;
    files.push({
      path: filePath,
      name: filePath.split("/").pop(),
      kind: kind === "d" ? "directory" : "file",
      size: Number.parseInt(size, 10) || 0,
      modifiedAt: (Number.parseInt(mtime, 10) || 0) * 1000
    });
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  const usedBytes = await workspaceUsedBytes(ensured.row);
  return {
    workspace: publicWorkspaceInfo(ensured.row, ensured.state, usedBytes),
    files
  };
}

async function openWorkspaceFile(userId, roles, rawPath) {
  const relPath = normalizeRelativePath(rawPath);
  const ensured = await ensureRunningForUser(userId, roles);
  let meta;
  try {
    meta = await statWorkspaceEntry(ensured.row, relPath);
  } catch (error) {
    throw dockerUnavailable(error);
  }
  if (!meta) throw new ServiceError(404, "file_not_found", "Không tìm thấy tệp.");
  if (meta.type !== "file") {
    throw new ServiceError(400, "not_a_file", "Đường dẫn không phải là tệp.");
  }
  const child = spawn(
    config.workspace.dockerBin,
    ["exec", ensured.row.container_name, "sh", "-c", 'cat -- "/workspace/$1"', "sh", relPath],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  child.stderr.resume();
  child.stdout.on("error", () => {});
  return {
    stream: child.stdout,
    child,
    size: meta.size,
    modifiedAt: meta.modifiedAt,
    fileName: relPath.split("/").pop()
  };
}

async function writeWorkspaceFile(userId, roles, rawPath, buffer) {
  const relPath = normalizeRelativePath(rawPath);
  const content = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  if (content.length > config.workspace.maxUploadBytes) {
    throw new ServiceError(
      413,
      "file_too_large",
      `Mỗi tệp tối đa ${Math.round(config.workspace.maxUploadBytes / (1024 * 1024))} MB.`
    );
  }
  const ensured = await ensureRunningForUser(userId, roles);
  let meta;
  try {
    meta = await statWorkspaceEntry(ensured.row, relPath);
  } catch (error) {
    throw dockerUnavailable(error);
  }
  if (meta && meta.type === "directory") {
    throw new ServiceError(400, "path_is_directory", "Đường dẫn đang là thư mục.");
  }
  const used = await workspaceUsedBytes(ensured.row);
  const previous = meta ? meta.size : 0;
  const quota = Number(ensured.row.quota_bytes);
  const quotaLabel = `${(quota / (1024 * 1024)).toFixed(0)} MB`;
  if (used - previous + content.length > quota) {
    throw new ServiceError(
      413,
      "workspace_quota_exceeded",
      `Dung lượng workspace ${quotaLabel} đã đầy. Hãy xóa bớt tệp trước khi tải lên.`
    );
  }
  const script = [
    "set -e",
    'target="/workspace/$1"',
    'mkdir -p "$(dirname "$target")"',
    'cat > "$target"'
  ].join("; ");
  try {
    await execWorkspace(ensured.row.container_name, script, [relPath], {
      input: content,
      timeoutMs: 60000
    });
  } catch (error) {
    if (/no space left|enospc/i.test(`${error.stderr || ""} ${error.message || ""}`)) {
      throw new ServiceError(
        413,
        "workspace_quota_exceeded",
        `Dung lượng workspace ${quotaLabel} đã đầy. Hãy xóa bớt tệp trước khi tải lên.`
      );
    }
    throw dockerUnavailable(error);
  }
  const newUsed = await workspaceUsedBytes(ensured.row);
  const finalUsed = Math.max(newUsed, used);
  if (quota > 0) {
    const previousPercent = (used / quota) * 100;
    const nextPercent = (finalUsed / quota) * 100;
    notificationService
      .createQuotaAlert({
        userId,
        previousPercent,
        usedPercent: nextPercent,
        usedBytes: finalUsed,
        quotaBytes: quota
      })
      .catch((error) => console.error("[usad-backend] Quota alert failed:", error.message));
  }
  return { path: relPath, size: content.length, usedBytes: finalUsed };
}

async function makeWorkspaceDirectory(userId, roles, rawPath) {
  const relPath = normalizeRelativePath(rawPath);
  const ensured = await ensureRunningForUser(userId, roles);
  try {
    await execWorkspace(
      ensured.row.container_name,
      'mkdir -p -- "/workspace/$1"',
      [relPath],
      { timeoutMs: 15000 }
    );
  } catch (error) {
    throw dockerUnavailable(error);
  }
  return { path: relPath };
}

async function deleteWorkspacePath(userId, roles, rawPath) {
  const relPath = normalizeRelativePath(rawPath);
  const ensured = await ensureRunningForUser(userId, roles);
  const script = [
    'target="/workspace/$1"',
    '[ -e "$target" ] || exit 4',
    'rm -rf -- "$target"'
  ].join("; ");
  try {
    await execWorkspace(ensured.row.container_name, script, [relPath], { timeoutMs: 20000 });
  } catch (error) {
    if (error.code === 4) {
      throw new ServiceError(404, "file_not_found", "Không tìm thấy tệp hoặc thư mục.");
    }
    throw dockerUnavailable(error);
  }
  return { deleted: relPath };
}

async function workspaceSnapshot(userId, roles = null) {
  const actualRoles = Array.isArray(roles) ? roles : await rolesForUser(userId);
  if (hasAdminRole(actualRoles)) {
    return {
      usesDocker: false,
      isAdmin: true,
      status: "not_applicable",
      running: false,
      quotaBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
      usedPercent: 0,
      note: "Admin không sử dụng Docker workspace."
    };
  }
  const rows = await db.query("SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1", [userId]);
  if (!rows.length) {
    return {
      usesDocker: true,
      provisioned: false,
      status: "not_provisioned",
      running: false,
      quotaBytes: config.workspace.quotaBytes,
      usedBytes: 0,
      freeBytes: config.workspace.quotaBytes,
      usedPercent: 0
    };
  }
  const row = rows[0];
  let state;
  try {
    state = await inspectContainer(row.container_name);
  } catch {
    state = { exists: false, running: false, status: "unknown" };
  }
  const usedBytes = state.running ? await workspaceUsedBytes(row) : 0;
  return {
    ...publicWorkspaceInfo(row, state, usedBytes),
    provisioned: true
  };
}

async function adminWorkspaceTarget(userId) {
  const roles = await rolesForUser(userId);
  if (hasAdminRole(roles)) {
    throw new ServiceError(
      400,
      "admin_no_workspace",
      "Tài khoản quản trị không sử dụng Docker workspace."
    );
  }
  const rows = await db.query("SELECT user_id FROM users WHERE user_id = ? AND deleted_at IS NULL LIMIT 1", [userId]);
  if (!rows.length) throw new ServiceError(404, "user_not_found", "Không tìm thấy tài khoản.");
  return roles;
}

async function startWorkspaceForUser(userId) {
  const roles = await adminWorkspaceTarget(userId);
  const ensured = await ensureWorkspaceLockedOrAdmin(userId, roles);
  const used = await workspaceUsedBytes(ensured.row);
  return publicWorkspaceInfo(ensured.row, ensured.state, used);
}

async function ensureWorkspaceLockedOrAdmin(userId, roles) {
  const ensured = await ensureWorkspace(userId, roles);
  if (!ensured.usesDocker) {
    throw new ServiceError(400, "admin_no_workspace", "Tài khoản quản trị không sử dụng Docker workspace.");
  }
  return ensured;
}

async function stopWorkspaceForUser(userId) {
  const roles = await adminWorkspaceTarget(userId);
  const rows = await db.query("SELECT * FROM user_workspaces WHERE user_id = ? LIMIT 1", [userId]);
  if (!rows.length) return workspaceSnapshot(userId, roles);
  const row = rows[0];
  const state = await inspectContainer(row.container_name).catch(() => ({ exists: false, running: false }));
  if (state.exists && state.running) {
    try {
      await runDockerText(["stop", "-t", "5", row.container_name], { timeoutMs: 15000 });
    } catch (error) {
      throw dockerUnavailable(error);
    }
  }
  await updateWorkspaceRow(userId, { status: "stopped", last_error: null });
  return workspaceSnapshot(userId, roles);
}

async function detachLoopDevice(imagePath) {
  const loopDevice = await findLoopDevice(imagePath);
  if (!loopDevice) return;
  let mounts = "";
  try {
    const { stdout } = await execFileAsync(FINDMNT_BIN, ["-n", "-o", "TARGET", "--source", loopDevice], {
      timeoutMs: 5000
    });
    mounts = String(stdout || "").trim();
  } catch (error) {
    // findmnt exits 1 when the loop device is not mounted.
    if (Number(error.code) !== 1) throw error;
    mounts = String(error.stdout || "").trim();
  }
  for (const target of mounts.split("\n").map((line) => line.trim()).filter(Boolean)) {
    await execFileAsync(UMOUNT_BIN, [target], { timeoutMs: 15000 });
  }
  await execFileAsync(LOSETUP_BIN, ["-d", loopDevice], { timeoutMs: 10000 });
}

async function resizeWorkspaceImage(row, newQuotaBytes) {
  const imagePath = row.volume_image_path;
  let stat = null;
  try {
    stat = await fsp.stat(imagePath);
  } catch {
    stat = null;
  }
  if (!stat || newQuotaBytes <= stat.size) return false;

  const state = await inspectContainer(row.container_name).catch(() => ({
    exists: false,
    running: false
  }));
  if (state.exists && state.running) {
    await runDockerText(["stop", "-t", "10", row.container_name], { timeoutMs: 20000 });
  }
  await detachLoopDevice(imagePath);

  const handle = await fsp.open(imagePath, "r+");
  try {
    await handle.truncate(newQuotaBytes);
  } finally {
    await handle.close();
  }
  const loopDevice = await ensureWorkspaceImage(row);

  try {
    await execFileAsync(E2FSCK_BIN, ["-f", "-y", loopDevice], { timeoutMs: 120000 });
  } catch (error) {
    const exitCode = Number(error.code);
    if (!(exitCode === 0 || exitCode === 1)) throw error;
  }
  await execFileAsync(RESIZE2FS_BIN, [loopDevice], { timeoutMs: 120000 });
  await updateWorkspaceRow(row.user_id, { status: "stopped", last_error: null });
  return true;
}

async function setWorkspaceQuota(userId, quotaBytesRaw, actorUserId) {
  const roles = await adminWorkspaceTarget(userId);
  const quotaBytes = Number(quotaBytesRaw);
  if (!Number.isInteger(quotaBytes) || quotaBytes < MIN_QUOTA_BYTES) {
    throw new ServiceError(
      400,
      "invalid_quota",
      `Hạn mức tối thiểu là ${Math.round(MIN_QUOTA_BYTES / (1024 * 1024))} MB.`
    );
  }
  if (quotaBytes > config.workspace.totalQuotaBytes) {
    throw new ServiceError(
      400,
      "invalid_quota",
      "Hạn mức vượt quá tổng dung lượng lưu trữ dùng chung."
    );
  }
  await assertPoolCapacity(userId, quotaBytes);
  let row = await getOrCreateWorkspaceRow(userId, quotaBytes);
  const currentQuota = Number(row.quota_bytes);
  if (currentQuota === quotaBytes) {
    return { workspace: await workspaceSnapshot(userId, roles), resized: false };
  }

  const state = await inspectContainer(row.container_name).catch(() => ({
    exists: false,
    running: false
  }));
  const usedBytes = state.running ? await workspaceUsedBytes(row) : 0;
  if (usedBytes > quotaBytes) {
    throw new ServiceError(
      400,
      "quota_below_usage",
      "Không thể đặt hạn mức thấp hơn dung lượng đang sử dụng."
    );
  }

  let resized = false;
  try {
    resized = await resizeWorkspaceImage(row, quotaBytes);
  } catch (error) {
    console.error("[usad-backend] Workspace resize failed:", error.message);
    throw new ServiceError(
      500,
      "workspace_resize_failed",
      "Không thể thay đổi kích thước ổ đĩa workspace. Hãy thử lại sau."
    );
  }
  await updateWorkspaceRow(userId, { quota_bytes: quotaBytes });
  const workspace = await workspaceSnapshot(userId, roles);
  return { workspace, resized };
}

async function restartWorkspaceForUser(userId) {
  const roles = await adminWorkspaceTarget(userId);
  const ensured = await ensureWorkspaceLockedOrAdmin(userId, roles);
  try {
    await runDockerText(["restart", "-t", "5", ensured.row.container_name], {
      timeoutMs: config.workspace.startupTimeoutMs
    });
    const state = await waitForContainerRunning(ensured.row.container_name);
    await updateWorkspaceRow(userId, {
      status: "running",
      container_id: state.containerId ? String(state.containerId).slice(0, 64) : null,
      last_started_at: new Date(),
      last_error: null
    });
    const used = await workspaceUsedBytes(ensured.row);
    return publicWorkspaceInfo(ensured.row, state, used);
  } catch (error) {
    throw dockerUnavailable(error);
  }
}

async function purgeWorkspaceResources(row) {
  if (!row || !row.container_name) return { purged: false };
  const errors = [];
  try {
    await runDockerText(["rm", "-f", row.container_name], { timeoutMs: 20000 });
  } catch (error) {
    if (!/no such (container|object)/i.test(`${error.stderr || ""} ${error.message || ""}`)) {
      errors.push(`container: ${error.message}`);
    }
  }
  try {
    await runDockerText(["volume", "rm", row.volume_name], { timeoutMs: 20000 });
  } catch (error) {
    if (!/no such volume/i.test(`${error.stderr || ""} ${error.message || ""}`)) {
      errors.push(`volume: ${error.message}`);
    }
  }
  if (row.volume_image_path) {
    try {
      await detachLoopDevice(row.volume_image_path);
    } catch (error) {
      errors.push(`loop: ${error.message}`);
    }
    await fsp.rm(row.volume_image_path, { force: true }).catch((error) => errors.push(`image: ${error.message}`));
  }
  if (row.loop_symlink_path) {
    await fsp.rm(row.loop_symlink_path, { force: true }).catch(() => {});
  }
  if (errors.length) console.error("[usad-backend] Workspace purge warnings:", errors.join("; ").slice(0, 500));
  return { purged: true, warnings: errors };
}

module.exports = {
  normalizeRelativePath,
  runtimeStatus,
  ensureWorkspace,
  getWorkspaceInfo,
  workspaceSnapshot,
  listWorkspaceFiles,
  openWorkspaceFile,
  writeWorkspaceFile,
  makeWorkspaceDirectory,
  deleteWorkspacePath,
  startWorkspaceForUser,
  stopWorkspaceForUser,
  restartWorkspaceForUser,
  setWorkspaceQuota,
  purgeWorkspaceResources,
  MIN_QUOTA_BYTES
};
