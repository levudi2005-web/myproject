"use strict";

const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const { config } = require("./config");

// Used to equalize timing when an account or credential row does not exist.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  "usad-timing-equalization-password",
  config.security.bcryptCost
);

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function randomOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function hmacHex(value, secret = config.security.hmacSecret) {
  return crypto.createHmac("sha256", secret).update(String(value), "utf8").digest("hex");
}

// Keyed HMAC-SHA-256 digest for low-entropy OTP and reset-token values.
function challengeDigest(context, subjectId, value) {
  return hmacHex(`${context}|${subjectId}|${value}`);
}

function safeEqualHex(left, right) {
  const leftBuffer = Buffer.from(String(left), "utf8");
  const rightBuffer = Buffer.from(String(right), "utf8");
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

async function hashPassword(password) {
  return bcrypt.hash(String(password), config.security.bcryptCost);
}

async function verifyPassword(password, passwordHash) {
  if (!passwordHash) {
    await bcrypt.compare(String(password), DUMMY_PASSWORD_HASH);
    return false;
  }
  try {
    return await bcrypt.compare(String(password), passwordHash);
  } catch {
    return false;
  }
}

module.exports = {
  randomToken,
  randomOtp,
  sha256Hex,
  hmacHex,
  challengeDigest,
  safeEqualHex,
  hashPassword,
  verifyPassword
};
