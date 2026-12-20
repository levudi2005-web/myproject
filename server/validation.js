"use strict";

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;
const PASSWORD_RULE_MESSAGE =
  "Mật khẩu cần ít nhất 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.";

function normalizeUsername(value) {
  return String(value ?? "").trim();
}

function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeIdentifier(value) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeOtp(value) {
  return String(value ?? "").trim();
}

function validateUsername(value) {
  if (!value) return "Vui lòng nhập tên đăng nhập.";
  if (!USERNAME_PATTERN.test(value)) {
    return "Tên đăng nhập phải gồm 3–32 ký tự chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.";
  }
  return null;
}

function validateEmail(value) {
  if (!value) return "Vui lòng nhập email.";
  if (value.length > 254) return "Email quá dài.";
  if (!EMAIL_PATTERN.test(value)) return "Vui lòng nhập email hợp lệ.";
  return null;
}

function validatePassword(value) {
  const password = String(value ?? "");
  if (password.length < 12) return PASSWORD_RULE_MESSAGE;
  if (password.length > 200) return "Mật khẩu quá dài.";
  if (
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password) ||
    !/[^\w\s]/.test(password)
  ) {
    return PASSWORD_RULE_MESSAGE;
  }
  return null;
}

function isValidOtp(value) {
  return OTP_PATTERN.test(String(value ?? ""));
}

function isValidIdentifier(value) {
  const identifier = String(value ?? "");
  return identifier.length >= 3 && identifier.length <= 254;
}

module.exports = {
  normalizeUsername,
  normalizeEmail,
  normalizeIdentifier,
  normalizeOtp,
  validateUsername,
  validateEmail,
  validatePassword,
  isValidOtp,
  isValidIdentifier
};
