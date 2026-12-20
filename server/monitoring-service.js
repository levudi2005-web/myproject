"use strict";

// Host telemetry for the admin command center: CPU, RAM, root/Docker/workspace
// filesystems and alert thresholds (80% warning, 90% danger). Reads Linux
// /proc and statfs directly so no native dependency is required.
const fs = require("node:fs");
const os = require("node:os");
const { config } = require("./config");

const ALERT_WARN_PERCENT = 80;
const ALERT_DANGER_PERCENT = 90;

function round1(value) {
  return Math.round(value * 10) / 10;
}

function cpuTotals() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const times = cpu.times || {};
    idle += Number(times.idle || 0) + Number(times.iowait || 0);
    total +=
      Number(times.user || 0) +
      Number(times.nice || 0) +
      Number(times.sys || 0) +
      Number(times.idle || 0) +
      Number(times.irq || 0) +
      Number(times.iowait || 0);
  }
  return { idle, total };
}

function readMemory() {
  const total = os.totalmem();
  let available = os.freemem();
  try {
    const info = fs.readFileSync("/proc/meminfo", "utf8");
    const kb = (name) => {
      const match = info.match(new RegExp(`^${name}:\\s*(\\d+)\\s*kB`, "m"));
      return match ? Number(match[1]) * 1024 : null;
    };
    const memTotal = kb("MemTotal");
    const memAvailable = kb("MemAvailable");
    if (memTotal) return { total: memTotal, available: memAvailable ?? os.freemem() };
  } catch {
    /* non-Linux fallback */
  }
  return { total, available };
}

function diskUsage(target, label) {
  try {
    const stats = fs.statfsSync(target);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const free = Number(stats.bavail) * Number(stats.bsize);
    const used = Math.max(0, total - free);
    const percent = total > 0 ? (used / total) * 100 : 0;
    return {
      label,
      path: target,
      available: true,
      totalBytes: total,
      usedBytes: used,
      freeBytes: free,
      usedPercent: round1(percent),
      warning: percent >= ALERT_WARN_PERCENT,
      critical: percent >= ALERT_DANGER_PERCENT
    };
  } catch (error) {
    return {
      label,
      path: target,
      available: false,
      totalBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
      usedPercent: 0,
      warning: false,
      critical: false,
      error: String(error.message || error).slice(0, 200)
    };
  }
}

function buildAlerts({ cpuPercent, memory, disk, workspaceDisk, dockerDisk }) {
  const alerts = [];
  const pushDiskAlert = (item, code, name) => {
    if (!item || !item.available) return;
    if (item.critical) {
      alerts.push({
        code: `${code}_critical`,
        severity: "critical",
        title: `${name} sắp đầy`,
        message: `${name} đã dùng ${item.usedPercent}% (ngưỡng nguy hiểm ${ALERT_DANGER_PERCENT}%).`,
        percent: item.usedPercent
      });
    } else if (item.warning) {
      alerts.push({
        code: `${code}_warning`,
        severity: "warning",
        title: `${name} vượt ${ALERT_WARN_PERCENT}%`,
        message: `${name} đã dùng ${item.usedPercent}% dung lượng.`,
        percent: item.usedPercent
      });
    }
  };
  if (cpuPercent >= 85) {
    alerts.push({
      code: "cpu_high",
      severity: cpuPercent >= 95 ? "critical" : "warning",
      title: "CPU tải cao",
      message: `CPU đang ở ${cpuPercent}%.`,
      percent: cpuPercent
    });
  }
  if (memory.usedPercent >= 85) {
    alerts.push({
      code: "memory_high",
      severity: memory.usedPercent >= 95 ? "critical" : "warning",
      title: "RAM sắp cạn",
      message: `RAM đã dùng ${memory.usedPercent}%.`,
      percent: memory.usedPercent
    });
  }
  pushDiskAlert(disk, "disk", "Ổ đĩa VPS");
  pushDiskAlert(workspaceDisk, "workspace_disk", "Phân vùng workspace");
  pushDiskAlert(dockerDisk, "docker_disk", "Kho Docker");
  return alerts;
}

async function snapshot() {
  const first = cpuTotals();
  await new Promise((resolve) => setTimeout(resolve, 160));
  const second = cpuTotals();
  const idleDelta = Math.max(0, second.idle - first.idle);
  const totalDelta = Math.max(0, second.total - first.total);
  const cpuPercent = totalDelta > 0 ? round1(Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100))) : 0;
  const memoryRaw = readMemory();
  const memoryUsed = Math.max(0, memoryRaw.total - memoryRaw.available);
  const memoryPercent = memoryRaw.total > 0 ? round1((memoryUsed / memoryRaw.total) * 100) : 0;
  const memory = {
    totalBytes: memoryRaw.total,
    usedBytes: memoryUsed,
    availableBytes: memoryRaw.available,
    usedPercent: memoryPercent
  };
  const disk = diskUsage("/", "Ổ đĩa VPS");
  const workspaceDisk = diskUsage(config.workspace.rootDir, "Phân vùng workspace");
  const dockerDisk = fs.existsSync("/var/lib/docker")
    ? diskUsage("/var/lib/docker", "Kho Docker")
    : { label: "Kho Docker", path: "/var/lib/docker", available: false, usedPercent: 0, warning: false, critical: false };
  const cpu = {
    cores: os.cpus().length || 1,
    model: os.cpus()[0]?.model || "CPU",
    usedPercent: cpuPercent,
    loadAverage: os.loadavg().map((value) => round1(value)),
    warning: cpuPercent >= 85
  };
  const alerts = buildAlerts({ cpuPercent, memory, disk, workspaceDisk, dockerDisk });
  return {
    host: {
      hostname: os.hostname(),
      platform: `${os.type()} ${os.release()}`,
      architecture: os.arch(),
      nodeVersion: process.version,
      uptimeSeconds: Math.round(os.uptime())
    },
    cpu,
    memory,
    disk,
    workspaceDisk,
    dockerDisk,
    alerts,
    thresholds: { warning: ALERT_WARN_PERCENT, danger: ALERT_DANGER_PERCENT },
    generatedAt: new Date().toISOString()
  };
}

module.exports = {
  ALERT_WARN_PERCENT,
  ALERT_DANGER_PERCENT,
  diskUsage,
  buildAlerts,
  snapshot
};
