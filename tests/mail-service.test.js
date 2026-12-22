"use strict";

const assert = require("node:assert/strict");
const net = require("node:net");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.resolve(__dirname, "..");
process.env.USAD_HMAC_SECRET =
  process.env.USAD_HMAC_SECRET || "test-hmac-secret-0123456789abcdef0123456789";
// Tests never touch the operator's real SMTP settings.
delete process.env.USAD_SMTP_HOST;
delete process.env.USAD_MAIL_FROM;

const mailService = require(path.join(projectRoot, "server/mail-service.js"));
const { ServiceError } = require(path.join(projectRoot, "server/errors.js"));

// Tiny in-process SMTP server that records the whole conversation.
function startFakeSmtp({ authMethods = "PLAIN LOGIN", rejectRcpt = false } = {}) {
  const received = [];
  const commands = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let dataLines = [];
    const send = (line) => socket.write(`${line}\r\n`);
    send("220 fake.smtp.local ESMTP test");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            received.push({ envelope: commands.slice(), raw: dataLines.join("\r\n") });
            dataLines = [];
            send("250 2.0.0 queued");
          } else {
            dataLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
          continue;
        }
        commands.push(line);
        if (/^EHLO/i.test(line)) {
          send("250-fake.smtp.local");
          send(`250-AUTH ${authMethods}`);
          send("250 8BITMIME");
        } else if (/^HELO/i.test(line)) {
          send("250 fake.smtp.local");
        } else if (/^AUTH PLAIN/i.test(line)) {
          send("235 2.7.0 authenticated");
        } else if (/^MAIL FROM:/i.test(line)) {
          send("250 2.1.0 ok");
        } else if (/^RCPT TO:/i.test(line)) {
          send(rejectRcpt ? "550 5.1.1 mailbox unavailable" : "250 2.1.5 ok");
        } else if (/^DATA$/i.test(line)) {
          inData = true;
          send("354 end with <CRLF>.<CRLF>");
        } else if (/^QUIT$/i.test(line)) {
          send("221 2.0.0 bye");
          socket.end();
        } else {
          send("250 ok");
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        port: server.address().port,
        received,
        commands,
        close: () => new Promise((done) => server.close(() => done()))
      });
    });
  });
}

test("mail transport is reported as unconfigured without SMTP variables", () => {
  assert.equal(mailService.isConfigured(), false);
  const status = mailService.getStatus();
  assert.equal(status.configured, false);
  assert.equal(status.from, null);
});

test("mail settings default to submission port with STARTTLS", () => {
  assert.equal(mailService.resolveSettings({}).host, "");
  const usable = mailService.resolveSettings({
    host: "smtp.example.com",
    from: "no-reply@example.com"
  });
  assert.equal(usable.port, 587);
  assert.equal(usable.starttls, true);
  assert.equal(usable.secure, false);
  assert.equal(usable.fromName, "USaD");
});

test("recipient validation blocks header injection and malformed addresses", () => {
  assert.equal(mailService.normalizeRecipient("  user@example.com "), "user@example.com");
  assert.throws(
    () => mailService.normalizeRecipient("user@example.com\r\nBcc: evil@example.com"),
    (error) => error instanceof ServiceError && error.code === "mail_invalid_recipient"
  );
  assert.throws(() => mailService.normalizeRecipient("not-an-email"), ServiceError);
  assert.throws(() => mailService.normalizeRecipient(""), ServiceError);
});

test("subject/display-name encoding is RFC 2047 safe and strips CRLF", () => {
  assert.equal(mailService.encodeHeaderWord("USaD OTP"), "USaD OTP");
  const encoded = mailService.encodeHeaderWord("USaD — Mã xác thực\r\nBcc: x@y.z");
  assert.match(encoded, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
  const decoded = Buffer.from(
    encoded.replace(/^=\?UTF-8\?B\?/, "").replace(/\?=$/, ""),
    "base64"
  ).toString("utf8");
  assert.equal(decoded, "USaD — Mã xác thực Bcc: x@y.z");
  assert.ok(!decoded.includes("\r") && !decoded.includes("\n"));
});

test("message builder emits base64 body, required headers and short lines", () => {
  const body = `.first line\r\nsecond line ${"x".repeat(120)}`;
  const message = mailService.buildMessage({
    from: "no-reply@usad.test",
    fromName: "USaD Mail",
    to: "user@example.com",
    subject: "Mã xác thực",
    text: body,
    date: new Date("2026-01-02T03:04:05Z")
  });
  assert.match(message.raw, /^From: "USaD Mail" <no-reply@usad\.test>\r\n/);
  assert.match(message.raw, /\r\nTo: <user@example\.com>\r\n/);
  assert.match(message.raw, /\r\nContent-Transfer-Encoding: base64\r\n/);
  assert.match(message.raw, /\r\nAuto-Submitted: auto-generated\r\n/);
  assert.match(message.raw, /\r\nDate: Fri, 02 Jan 2026 03:04:05 GMT\r\n/);
  assert.ok(message.messageId.endsWith("@usad.test>"));
  const [headers, encodedBody] = message.raw.split("\r\n\r\n");
  assert.ok(headers.includes("Subject: =?UTF-8?B?"));
  const lines = encodedBody.trimEnd().split("\r\n");
  for (const line of lines) assert.ok(line.length <= 76, `line too long: ${line.length}`);
  const decoded = Buffer.from(encodedBody.replace(/\r\n/g, ""), "base64").toString("utf8");
  assert.equal(decoded, body);
});

function smtpOverrides(port, extra = {}) {
  return {
    host: "127.0.0.1",
    port,
    secure: false,
    starttls: false,
    user: "",
    password: "",
    from: "no-reply@usad.test",
    fromName: "USaD",
    timeoutMs: 4000,
    allowInsecure: true,
    ...extra
  };
}

test("sendMail reports email_delivery_unavailable when SMTP is not configured", async () => {
  await assert.rejects(
    mailService.sendMail({ to: "user@example.com", subject: "s", text: "t" }),
    (error) =>
      error instanceof ServiceError &&
      error.status === 503 &&
      error.code === "email_delivery_unavailable" &&
      error.message === mailService.EMAIL_UNAVAILABLE_MESSAGE
  );
});

test("sendMail rejects HTML bodies instead of silently downgrading them", async () => {
  const smtp = await startFakeSmtp();
  try {
    await assert.rejects(
      mailService.sendMail({
        to: "user@example.com",
        subject: "s",
        text: "t",
        html: "<b>x</b>",
        smtp: smtpOverrides(smtp.port)
      }),
      (error) => error instanceof ServiceError && error.code === "mail_html_unsupported"
    );
  } finally {
    await smtp.close();
  }
});

test("sendMail delivers a verification code over SMTP and never before acceptance", async () => {
  const smtp = await startFakeSmtp();
  try {
    const result = await mailService.sendMail({
      to: "user@example.com",
      subject: "USaD — Mã xác thực email",
      text: "Mã xác thực (OTP): 123456\r\nMã có hiệu lực trong 5 phút.",
      smtp: smtpOverrides(smtp.port)
    });
    assert.equal(result.accepted[0], "user@example.com");
    assert.equal(result.encrypted, false);
    assert.equal(smtp.received.length, 1);
    const { raw, envelope } = smtp.received[0];
    assert.ok(envelope.some((line) => line === "MAIL FROM:<no-reply@usad.test>"));
    assert.ok(envelope.some((line) => line === "RCPT TO:<user@example.com>"));
    const [, encodedBody] = raw.split("\r\n\r\n");
    const decoded = Buffer.from(encodedBody.replace(/\r\n/g, ""), "base64").toString("utf8");
    assert.match(decoded, /OTP\): 123456/);
    assert.match(decoded, /5 phút/);
  } finally {
    await smtp.close();
  }
});

test("sendMail authenticates with AUTH PLAIN when credentials are configured", async () => {
  const smtp = await startFakeSmtp({ authMethods: "PLAIN LOGIN" });
  try {
    await mailService.sendMail({
      to: "user@example.com",
      subject: "OTP",
      text: "code",
      smtp: smtpOverrides(smtp.port, { user: "mailer", password: "s3cret" })
    });
    const authLine = smtp.commands.find((line) => line.startsWith("AUTH PLAIN "));
    assert.ok(authLine, "AUTH PLAIN expected");
    const credentials = Buffer.from(authLine.slice("AUTH PLAIN ".length), "base64")
      .toString("utf8")
      .split("\u0000");
    assert.deepEqual(credentials, ["", "mailer", "s3cret"]);
  } finally {
    await smtp.close();
  }
});

test("sendMail refuses to send credentials over an unencrypted channel", async () => {
  const smtp = await startFakeSmtp();
  try {
    await assert.rejects(
      mailService.sendMail({
        to: "user@example.com",
        subject: "OTP",
        text: "code",
        smtp: smtpOverrides(smtp.port, {
          user: "mailer",
          password: "s3cret",
          allowInsecure: false
        })
      }),
      (error) =>
        error instanceof ServiceError &&
        error.status === 502 &&
        error.code === "email_delivery_failed" &&
        error.details &&
        error.details.stage === "auth"
    );
    assert.ok(!smtp.commands.some((line) => line.startsWith("AUTH")));
  } finally {
    await smtp.close();
  }
});

test("sendMail surfaces SMTP rejections as email_delivery_failed", async () => {
  const smtp = await startFakeSmtp({ rejectRcpt: true });
  try {
    await assert.rejects(
      mailService.sendMail({
        to: "user@example.com",
        subject: "OTP",
        text: "code",
        smtp: smtpOverrides(smtp.port)
      }),
      (error) =>
        error instanceof ServiceError &&
        error.status === 502 &&
        error.code === "email_delivery_failed" &&
        error.details &&
        error.details.stage === "rcpt_to"
    );
    assert.equal(smtp.received.length, 0);
  } finally {
    await smtp.close();
  }
});

test("sendMail reports connection failures without leaking credentials", async () => {
  const probe = net.createServer();
  const closedPort = await new Promise((resolve) => {
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
  await assert.rejects(
    mailService.sendMail({
      to: "user@example.com",
      subject: "OTP",
      text: "code",
      smtp: smtpOverrides(closedPort, { timeoutMs: 1500 })
    }),
    (error) =>
      error instanceof ServiceError &&
      error.status === 502 &&
      error.code === "email_delivery_failed" &&
      !String(error.message).includes("s3cret")
  );
});

