"use strict";

// Minimal SMTP client used for transactional account mail (verification and
// password-reset OTP codes). USaD does not bundle a mail server: the transport
// is configured exclusively through USAD_SMTP_* / USAD_MAIL_FROM variables.
//
// Contract: sendMail() never reports success unless the receiving SMTP server
// accepted the message. When no SMTP transport is configured the caller gets a
// ServiceError(503, "email_delivery_unavailable") so the API can answer
// honestly instead of pretending a mail was sent.
const crypto = require("node:crypto");
const net = require("node:net");
const os = require("node:os");
const tls = require("node:tls");
const { config } = require("./config");
const { ServiceError } = require("./errors");

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SMTP_STATUS_PATTERN = /^(\d{3})([ -])?/;
const DEFAULT_TIMEOUT_MS = 10000;

const EMAIL_UNAVAILABLE_MESSAGE =
  "Máy chủ chưa được cấu hình dịch vụ gửi email (SMTP) nên không thể gửi mã xác thực. Vui lòng liên hệ quản trị viên USaD.";

function resolveSettings(overrides = {}) {
  const base = config.mail || {};
  const settings = {
    host: String(overrides.host ?? base.host ?? "").trim(),
    port: Number(overrides.port ?? base.port) || 587,
    secure: overrides.secure ?? base.secure ?? false,
    starttls: overrides.starttls ?? base.starttls ?? true,
    user: String(overrides.user ?? base.user ?? "").trim(),
    password: String(overrides.password ?? base.password ?? ""),
    from: String(overrides.from ?? base.from ?? "").trim(),
    fromName: String(overrides.fromName ?? base.fromName ?? "USaD").trim(),
    timeoutMs: Number(overrides.timeoutMs ?? base.timeoutMs) || DEFAULT_TIMEOUT_MS,
    allowInsecure: Boolean(overrides.allowInsecure ?? base.allowInsecure ?? false),
    rejectUnauthorized: overrides.rejectUnauthorized ?? base.rejectUnauthorized ?? true
  };
  settings.secure = Boolean(settings.secure);
  settings.starttls = Boolean(settings.starttls);
  settings.allowInsecure = Boolean(settings.allowInsecure);
  settings.rejectUnauthorized = Boolean(settings.rejectUnauthorized);
  return settings;
}

function isUsable(settings) {
  if (!settings.host) return false;
  if (!EMAIL_PATTERN.test(settings.from)) return false;
  if (settings.user && !settings.password) return false;
  if (!settings.user && settings.password) return false;
  return true;
}

function isConfigured() {
  return isUsable(resolveSettings());
}

// Safe, secret-free view for diagnostics and tests.
function getStatus() {
  const settings = resolveSettings();
  return {
    configured: isUsable(settings),
    host: settings.host || null,
    port: settings.port,
    secure: settings.secure,
    starttls: settings.starttls,
    authenticated: Boolean(settings.user),
    from: settings.from || null
  };
}

function unavailableError() {
  return new ServiceError(503, "email_delivery_unavailable", EMAIL_UNAVAILABLE_MESSAGE);
}

function normalizeRecipient(value) {
  const recipient = String(value || "").trim();
  if (!recipient || /[\r\n\s]/.test(recipient) || !EMAIL_PATTERN.test(recipient)) {
    throw new ServiceError(400, "mail_invalid_recipient", "Địa chỉ email nhận không hợp lệ.");
  }
  return recipient;
}

function encodeHeaderWord(value) {
  const text = String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function wrapBase64(value) {
  return Buffer.from(String(value ?? ""), "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");
}

function buildMessage({ from, fromName, to, subject, text, date = new Date() }) {
  const sender = normalizeRecipient(from);
  const recipient = normalizeRecipient(to);
  const domain = sender.split("@")[1] || "usad.local";
  const displayName = String(fromName || "").replace(/[\r\n]+/g, " ").trim();
  const fromHeader = displayName
    ? `"${encodeHeaderWord(displayName).replace(/"/g, "'")}" <${sender}>`
    : `<${sender}>`;
  const messageId = `<${crypto.randomBytes(16).toString("hex")}@${domain}>`;
  const headers = [
    `From: ${fromHeader}`,
    `To: <${recipient}>`,
    `Subject: ${encodeHeaderWord(subject)}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "Auto-Submitted: auto-generated"
  ];
  const body = wrapBase64(text).replace(/^\./gm, "..");
  return { messageId, raw: `${headers.join("\r\n")}\r\n\r\n${body}\r\n` };
}

class SmtpError extends Error {
  constructor(message, { code = 0, stage = "smtp", lines = [] } = {}) {
    super(message);
    this.name = "SmtpError";
    this.smtpCode = code;
    this.stage = stage;
    this.lines = lines;
  }
}

function createSession(socket, settings) {
  let activeSocket = socket;
  let buffer = "";
  let current = null;
  let response = null;
  let failure = null;
  let encrypted = Boolean(settings.secure);
  const waiters = [];

  function settle() {
    while (waiters.length) {
      if (response) {
        const waiter = waiters.shift();
        const reply = response;
        response = null;
        waiter.resolve(reply);
      } else if (failure) {
        waiters.shift().reject(failure);
      } else {
        break;
      }
    }
  }

  function onData(chunk) {
    buffer += chunk.toString("utf8");
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, "");
      buffer = buffer.slice(index + 1);
      const match = SMTP_STATUS_PATTERN.exec(line);
      if (current === null) {
        if (match) {
          current = { code: Number(match[1]), lines: [line.slice(4)], complete: match[2] !== "-" };
        }
      } else if (match) {
        current.lines.push(line.slice(4));
        if (match[2] !== "-") current.complete = true;
      }
      if (current && current.complete) {
        response = { code: current.code, lines: current.lines };
        current = null;
        settle();
      }
      index = buffer.indexOf("\n");
    }
  }

  function onFailure(error) {
    if (!failure) {
      failure = error instanceof Error ? error : new Error(String(error));
    }
    settle();
  }

  function attach(target) {
    target.on("data", onData);
    target.on("error", onFailure);
    target.on("close", () => onFailure(new SmtpError("smtp_connection_closed", { stage: "socket" })));
    target.setTimeout(settings.timeoutMs, () => {
      target.destroy(new SmtpError("smtp_timeout", { stage: "socket" }));
    });
  }

  attach(activeSocket);

  function read() {
    if (response) {
      const reply = response;
      response = null;
      return Promise.resolve(reply);
    }
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      waiters.push({ resolve, reject });
    });
  }

  function write(data) {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      activeSocket.write(data, "utf8", (error) => (error ? reject(error) : resolve()));
    });
  }

  async function command(line, expected, stage = "smtp") {
    await write(`${line}\r\n`);
    const reply = await read();
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (!allowed.includes(reply.code)) {
      throw new SmtpError(`smtp_rejected:${stage}`, { code: reply.code, stage, lines: reply.lines });
    }
    return reply;
  }

  async function upgradeTls() {
    if (buffer.length || response) {
      throw new SmtpError("smtp_unexpected_data", { stage: "starttls" });
    }
    activeSocket.removeAllListeners("data");
    activeSocket.removeAllListeners("error");
    activeSocket.removeAllListeners("close");
    activeSocket.setTimeout(0);
    const secureSocket = tls.connect({
      socket: activeSocket,
      servername: settings.host,
      rejectUnauthorized: settings.rejectUnauthorized
    });
    await new Promise((resolve, reject) => {
      secureSocket.once("secureConnect", resolve);
      secureSocket.once("error", reject);
    }).catch((error) => {
      throw new SmtpError(`starttls_failed:${error.message}`, { stage: "starttls" });
    });
    activeSocket = secureSocket;
    attach(activeSocket);
    encrypted = true;
  }

  function close() {
    try {
      activeSocket.destroy();
    } catch {
      /* socket already closed */
    }
  }

  return {
    read,
    write,
    command,
    upgradeTls,
    close,
    get encrypted() {
      return encrypted;
    }
  };
}

function heloName() {
  const host = String(os.hostname() || "").replace(/[^A-Za-z0-9.-]/g, "");
  return host || "localhost";
}

function openSocket(settings) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    if (settings.secure) {
      const secureSocket = tls.connect(
        {
          host: settings.host,
          port: settings.port,
          servername: settings.host,
          rejectUnauthorized: settings.rejectUnauthorized
        },
        () => {
          secureSocket.removeListener("error", onError);
          resolve(secureSocket);
        }
      );
      secureSocket.once("error", onError);
      return;
    }
    const socket = net.connect({ host: settings.host, port: settings.port }, () => {
      socket.removeListener("error", onError);
      resolve(socket);
    });
    socket.once("error", onError);
  });
}

function parseCapabilities(reply) {
  return reply.lines.slice(1).map((line) => String(line).trim());
}

function findAuthMechanisms(capabilities) {
  const authLine = capabilities.find((line) => /^AUTH[\s=]/i.test(line));
  if (!authLine) return [];
  return authLine
    .replace(/^AUTH[\s=]/i, "")
    .split(/\s+/)
    .map((token) => token.toUpperCase())
    .filter(Boolean);
}

function wrapDeliveryError(error) {
  if (error instanceof ServiceError) return error;
  const stage = error && error.stage ? error.stage : "smtp";
  const smtpCode = error && error.smtpCode ? error.smtpCode : 0;
  console.error("[usad-backend] SMTP delivery failed:", stage, smtpCode, error && error.message);
  return new ServiceError(
    502,
    "email_delivery_failed",
    "Không thể gửi email xác thực lúc này. Vui lòng thử lại sau ít phút hoặc liên hệ quản trị viên USaD.",
    { stage, smtpCode: smtpCode || null }
  );
}

async function sendMail({ to, subject, text, html, smtp } = {}) {
  const settings = resolveSettings(smtp || {});
  if (!isUsable(settings)) throw unavailableError();

  const recipient = normalizeRecipient(to);
  if (html) {
    throw new ServiceError(400, "mail_html_unsupported", "Nội dung HTML chưa được hỗ trợ.");
  }
  const message = buildMessage({
    from: settings.from,
    fromName: settings.fromName,
    to: recipient,
    subject: subject || "(không có tiêu đề)",
    text: text || ""
  });

  let session;
  try {
    const socket = await openSocket(settings).catch((error) => {
      throw new SmtpError(`smtp_connect_failed:${error.code || error.message}`, { stage: "connect" });
    });
    session = createSession(socket, settings);

    const greeting = await session.read();
    if (greeting.code !== 220) {
      throw new SmtpError("smtp_rejected:greeting", { code: greeting.code, stage: "greeting", lines: greeting.lines });
    }

    let ehloReply = await session.command(`EHLO ${heloName()}`, [250, 500, 502], "ehlo");
    let capabilities = ehloReply.code === 250 ? parseCapabilities(ehloReply) : [];
    if (ehloReply.code !== 250) {
      await session.command(`HELO ${heloName()}`, 250, "helo");
    }

    if (!settings.secure && settings.starttls && capabilities.some((line) => /^STARTTLS$/i.test(line))) {
      await session.command("STARTTLS", 220, "starttls");
      await session.upgradeTls();
      ehloReply = await session.command(`EHLO ${heloName()}`, 250, "ehlo");
      capabilities = parseCapabilities(ehloReply);
    }

    if (settings.user && settings.password) {
      if (!session.encrypted && !settings.allowInsecure) {
        throw new SmtpError("smtp_tls_required", { stage: "auth" });
      }
      const mechanisms = findAuthMechanisms(capabilities);
      const plainToken = Buffer.from(`\u0000${settings.user}\u0000${settings.password}`, "utf8").toString("base64");
      if (mechanisms.includes("PLAIN")) {
        await session.command(`AUTH PLAIN ${plainToken}`, 235, "auth");
      } else if (mechanisms.includes("LOGIN")) {
        await session.command("AUTH LOGIN", 334, "auth");
        await session.command(Buffer.from(settings.user, "utf8").toString("base64"), 334, "auth");
        await session.command(Buffer.from(settings.password, "utf8").toString("base64"), 235, "auth");
      } else if (settings.allowInsecure) {
        await session.command(`AUTH PLAIN ${plainToken}`, 235, "auth");
      } else {
        throw new SmtpError("smtp_auth_unsupported", { stage: "auth" });
      }
    }

    await session.command(`MAIL FROM:<${settings.from}>`, 250, "mail_from");
    await session.command(`RCPT TO:<${recipient}>`, [250, 251], "rcpt_to");
    await session.command("DATA", 354, "data");
    await session.write(`${message.raw}.\r\n`);
    const accepted = await session.read();
    if (accepted.code !== 250) {
      throw new SmtpError("smtp_rejected:data_end", { code: accepted.code, stage: "data", lines: accepted.lines });
    }
    await session.command("QUIT", 221, "quit").catch(() => {});
    return {
      messageId: message.messageId,
      accepted: [recipient],
      encrypted: session.encrypted
    };
  } catch (error) {
    throw wrapDeliveryError(error);
  } finally {
    if (session) session.close();
  }
}

module.exports = {
  EMAIL_UNAVAILABLE_MESSAGE,
  EMAIL_PATTERN,
  buildMessage,
  encodeHeaderWord,
  getStatus,
  isConfigured,
  normalizeRecipient,
  resolveSettings,
  sendMail
};
