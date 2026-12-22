"use strict";

// Human-readable browser/OS/device labels derived from a User-Agent header.
// Shared by the admin session table and the user "active sessions" list.
function describeUserAgent(userAgent) {
  const ua = String(userAgent || "");
  if (!ua) return { browser: "Không xác định", os: "Không xác định", device: "Không xác định" };
  let browser = "Trình duyệt khác";
  const edge = ua.match(/Edg(?:e|A|iOS)?\/([\d.]+)/);
  const opera = ua.match(/OPR\/([\d.]+)/);
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  const safari = ua.match(/Version\/([\d.]+).*Safari/);
  if (edge) browser = `Edge ${edge[1].split(".")[0]}`;
  else if (opera) browser = `Opera ${opera[1].split(".")[0]}`;
  else if (firefox) browser = `Firefox ${firefox[1].split(".")[0]}`;
  else if (chrome) browser = `Chrome ${chrome[1].split(".")[0]}`;
  else if (safari) browser = `Safari ${safari[1].split(".")[0]}`;
  else if (/curl/i.test(ua)) browser = "curl";
  else if (/node/i.test(ua)) browser = "Node.js";
  let osName = "Hệ điều hành khác";
  if (/Windows NT 10/.test(ua)) osName = "Windows";
  else if (/Windows NT/.test(ua)) osName = "Windows";
  else if (/iPhone|iPad|iPod/.test(ua)) osName = "iOS";
  else if (/Android/.test(ua)) osName = "Android";
  else if (/Mac OS X/.test(ua)) osName = "macOS";
  else if (/Linux/.test(ua)) osName = "Linux";
  const device = /iPad|Tablet/i.test(ua)
    ? "Máy tính bảng"
    : /Mobi|iPhone|Android/i.test(ua)
      ? "Điện thoại"
      : /curl|node/i.test(ua)
        ? "API"
        : "Máy tính";
  return { browser, os: osName, device };
}

module.exports = { describeUserAgent };
