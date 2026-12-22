"use strict";

const languageButtons = document.querySelectorAll("[data-language]");
const themeButtons = document.querySelectorAll("button[data-theme]");
const themeManager = typeof window !== "undefined" && window.USADTheme ? window.USADTheme : null;
const authViews = document.querySelectorAll("[data-auth-view]");

function preferencesAllowed() {
  return Boolean(
    typeof window !== "undefined" &&
      window.USADConsent &&
      typeof window.USADConsent.preferencesAllowed === "function" &&
      window.USADConsent.preferencesAllowed()
  );
}

function savedPreference(key) {
  if (!preferencesAllowed()) return null;
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}
const loginForm = document.querySelector("#login-form");
const signupForm = document.querySelector("#signup-form");
const signupOtpForm = document.querySelector("#signup-otp-form");
const signupOtpDigits = document.querySelectorAll(".signup-otp-digit");

const apiBase = "/api";
const apiUnavailableStatuses = [404, 405, 502, 503, 504];
let pendingSignup = null;
let pendingReset = null;

function nextTarget() {
  const next = new URLSearchParams(window.location.search).get("next") || "";
  if (next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")) return next;
  return "/workspace.html";
}

async function apiRequest(path, options = {}) {
  const { method = "GET", body } = options;
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin"
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return { ok: response.ok, status: response.status, payload };
}

function isApiUnavailable(result) {
  return !result || apiUnavailableStatuses.includes(result.status);
}

async function tryApi(path, options) {
  try {
    return await apiRequest(path, options);
  } catch {
    return null;
  }
}

// USAD_OTP_DEV_MODE lets the backend return OTP codes in API responses for
// local development. Never surface those codes in the UI unless the page is
// being served from a loopback host, so a misconfigured production server
// cannot leak one-time codes through the browser.
function isLoopbackHost() {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

function otpFeedbackText(payload, buildDevText, buildPlainText) {
  const otp = isLoopbackHost() && payload ? payload.devOtp : null;
  return otp ? buildDevText(otp) : buildPlainText();
}

function setTheme(theme) {
  const nextTheme = theme === "dark" ? "dark" : "light";
  if (themeManager) {
    themeManager.apply(nextTheme, { persist: true });
    return;
  }
  document.documentElement.dataset.theme = nextTheme;
  if (preferencesAllowed()) {
    try {
      localStorage.setItem("usad_theme", nextTheme);
    } catch (error) {
      /* storage may be unavailable */
    }
  }
  themeButtons.forEach((button) => {
    const selected = button.dataset.theme === nextTheme;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function setLanguage(language) {
  document.documentElement.lang = language;
  if (preferencesAllowed()) {
    try {
      localStorage.setItem("usad_language", language);
    } catch (error) {
      /* storage may be unavailable */
    }
  }
  languageButtons.forEach((button) => {
    const selected = (button.dataset.language === language);
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  const text = language === "en"
    ? {
        loginTitle: "Sign in to USaD",
        signupTitle: "Create account",
        forgotTitle: "Password recovery",
        loginUser: "Username or email",
        password: "Password",
        forgot: "Forgot password?",
        remember: "Remember me",
        login: "Sign in",
        signupPrompt: "New to USaD?",
        signup: "Create account",
        signupUser: "Username",
        email: "Email",
        confirm: "Confirm password",
        back: "Back to sign in",
        recovery: "Send request",
        social: "Or continue with",
        dark: "Dark",
        light: "Light"
      }
    : {
        loginTitle: "Đăng nhập vào USaD",
        signupTitle: "Tạo tài khoản",
        forgotTitle: "Khôi phục mật khẩu",
        loginUser: "Tên đăng nhập hoặc email",
        password: "Mật khẩu",
        forgot: "Quên mật khẩu?",
        remember: "Ghi nhớ tôi",
        login: "Đăng nhập",
        signupPrompt: "Chưa có tài khoản?",
        signup: "Tạo tài khoản",
        signupUser: "Tên đăng nhập",
        email: "Email",
        confirm: "Xác nhận mật khẩu",
        back: "Quay lại đăng nhập",
        recovery: "Gửi yêu cầu",
        social: "Hoặc tiếp tục với",
        dark: "Tối",
        light: "Sáng"
      };

  document.querySelector("#login-title").textContent = text.loginTitle;
  document.querySelector("#signup-title").textContent = text.signupTitle;
  document.querySelector("#forgot-title").textContent = text.forgotTitle;
  document.querySelector("#username-field label").textContent = text.loginUser;
  document.querySelector("#password-field label").textContent = text.password;
  document.querySelector("#password-field .static-link").textContent = text.forgot;
  document.querySelector(".remember > span:last-child").textContent = text.remember;
  document.querySelector("#login-button .submit-copy[data-submit-copy='normal']").textContent = text.login;
  document.querySelector("#login-button .submit-copy[data-submit-copy='loading']").textContent =
    language === "en" ? "Working..." : "Đang xử lý...";
  document.querySelector("#signup-username-field label").textContent = text.signupUser;
  document.querySelector("#signup-email-field label").textContent = text.email;
  document.querySelector("#signup-password-field label").textContent = text.password;
  document.querySelector("#signup-confirm-field label").textContent = text.confirm;
  document.querySelector("#forgot-email-field label").textContent = text.email;
  document.querySelector("#signup-button").textContent = text.signup;
  const consentRow = document.querySelector(".consent-row");
  if (consentRow) {
    consentRow.innerHTML = language === "en"
      ? '<input id="signup-consent" type="checkbox" required><span class="checkmark" aria-hidden="true"></span><span>I have read and agree to the <a href="terms.html" target="_blank" rel="noopener">Terms of Service</a>, <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>, <a href="cookies.html" target="_blank" rel="noopener">Cookie Policy</a> and <a href="security-policy.html" target="_blank" rel="noopener">Session &amp; Security Policy</a>.</span>'
      : '<input id="signup-consent" type="checkbox" required><span class="checkmark" aria-hidden="true"></span><span>Tôi đã đọc và đồng ý với <a href="terms.html" target="_blank" rel="noopener">Điều khoản sử dụng</a>, <a href="privacy.html" target="_blank" rel="noopener">Chính sách quyền riêng tư</a>, <a href="cookies.html" target="_blank" rel="noopener">Chính sách Cookie</a> và <a href="security-policy.html" target="_blank" rel="noopener">Chính sách Session &amp; bảo mật</a>.</span>';
  }
  document.querySelector("#forgot-email-form .submit-button").textContent = language === "en" ? "Send OTP" : "Gửi mã OTP";
  document.querySelector("#forgot-otp-form .submit-button").textContent = language === "en" ? "Verify OTP" : "Xác nhận OTP";
  document.querySelector("#resend-otp").textContent = language === "en" ? "Resend OTP" : "Gửi lại mã OTP";
  document.querySelector("#forgot-reset-form .submit-button").textContent = language === "en" ? "Reset password" : "Đặt lại mật khẩu";
  document.querySelector("#signup-otp-form .submit-button").textContent =
    language === "en" ? "Verify and create account" : "Xác thực và đăng ký";
  document.querySelector("#signup-resend-otp").textContent =
    language === "en" ? "Resend OTP" : "Gửi lại mã OTP";

  const loginPrompt = document.querySelector("#login-view .signup-prompt");
  loginPrompt.innerHTML = `<span>${text.signupPrompt}</span> <a class="static-link" href="#signup" data-auth-link="signup">${text.signup}</a>`;
  loginPrompt.querySelector("[data-auth-link]").addEventListener("click", (event) => {
    event.preventDefault();
    navigateView("signup");
  });

  const signupPrompt = document.querySelector("#signup-view .signup-prompt");
  signupPrompt.innerHTML = `<span>${language === "en" ? "Already have an account?" : "Đã có tài khoản?"}</span> <a class="static-link" href="#" data-auth-link="login">${text.login}</a>`;
  signupPrompt.querySelector("[data-auth-link]").addEventListener("click", (event) => {
    event.preventDefault();
    navigateView("login");
  });

  document.querySelector("#forgot-view .signup-prompt").innerHTML =
    `<a class="static-link" href="#" data-auth-link="login">${text.back}</a>`;
  document.querySelector("#forgot-view .signup-prompt [data-auth-link]").addEventListener("click", (event) => {
    event.preventDefault();
    navigateView("login");
  });

  document.querySelectorAll(".separator span").forEach((span) => span.textContent = text.social);
  document.querySelector('button[data-theme="light"] span').textContent = text.light;
  document.querySelector('button[data-theme="dark"] span').textContent = text.dark;
  document.querySelector("#login-button").dataset.state = "ready";
  try {
    document.dispatchEvent(new CustomEvent("usad:languagechange", { detail: { language } }));
  } catch (error) {
    /* CustomEvent is optional in very old browsers */
  }
}

function getView() {
  const hash = window.location.hash.slice(1);
  return ["signup", "forgot-password"].includes(hash) ? hash : "login";
}

function setView(view, focus = true) {
  authViews.forEach((authView) => {
    authView.hidden = authView.dataset.authView !== view;
  });
  if (view === "signup" && typeof setSignupStep === "function") {
    setSignupStep("details");
  }
  if (view === "login") document.title = "Đăng nhập | USaD";
  if (view === "signup") document.title = "Tạo tài khoản | USaD";
  if (view === "forgot-password") document.title = "Khôi phục mật khẩu | USaD";
  if (focus) document.querySelector(`[data-auth-view="${view}"] h2`)?.focus();
}

function navigateView(view) {
  const hash = view === "login" ? "" : `#${view}`;
  window.history.pushState(null, "", `${window.location.pathname}${hash}`);
  setView(view);
  if (view === "forgot-password" && typeof setRecoveryStep === "function") {
    setRecoveryStep("email");
  }
  if (view === "signup" && typeof setSignupStep === "function") {
    setSignupStep("details");
  }
}

document.querySelectorAll("[data-auth-link]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    navigateView(link.dataset.authLink);
  });
});

window.addEventListener("popstate", () => setView(getView()));

if (!themeManager) {
  themeButtons.forEach((button) => button.addEventListener("click", () => setTheme(button.dataset.theme)));
}
languageButtons.forEach((button) => button.addEventListener("click", () => setLanguage(button.dataset.language)));

setTheme(savedPreference("usad_theme") === "dark" ? "dark" : "light");
setLanguage(savedPreference("usad_language") === "en" ? "en" : "vi");
setView(getView(), false);

document.querySelectorAll(".input-wrap input").forEach((input) => {
  const update = () => input.closest(".input-wrap").dataset.filled = String(input.value.length > 0);
  input.addEventListener("input", update);
  update();
});

const signupFieldRefs = {
  username: document.querySelector("#signup-username"),
  email: document.querySelector("#signup-email"),
  password: document.querySelector("#signup-password"),
  confirm: document.querySelector("#signup-confirm")
};

function setFieldHint(id, state, message) {
  const hint = document.getElementById(id);
  if (!hint) return;
  if (state) hint.dataset.state = state;
  else delete hint.dataset.state;
  if (message) hint.textContent = message;
}

function validateSignupField(kind, report = false) {
  const input = signupFieldRefs[kind];
  if (!input) return null;
  const value = input.value;
  let error = null;
  if (kind === "username") {
    if (!value.trim()) error = "Vui lòng nhập tên đăng nhập (3–32 ký tự chữ, số, dấu chấm, gạch dưới, gạch ngang).";
    else if (value.trim().length < 3) error = "Tên đăng nhập cần ít nhất 3 ký tự.";
    else if (value.trim().length > 32) error = "Tên đăng nhập tối đa 32 ký tự.";
    else if (!/^[A-Za-z0-9_.-]+$/.test(value.trim())) error = "Tên đăng nhập chỉ gồm chữ, số, dấu chấm (.), gạch dưới (_) hoặc gạch ngang (-).";
  } else if (kind === "email") {
    if (!value.trim()) error = "Vui lòng nhập email.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) error = "Email chưa đúng định dạng (ví dụ: ban@example.com).";
  } else if (kind === "password") {
    const missing = [];
    if (value.length < 12) missing.push("tối thiểu 12 ký tự");
    if (!/[a-z]/.test(value)) missing.push("chữ thường");
    if (!/[A-Z]/.test(value)) missing.push("chữ hoa");
    if (!/\d/.test(value)) missing.push("số");
    if (!/[^\w\s]/.test(value)) missing.push("ký tự đặc biệt");
    if (!value) error = "Vui lòng nhập mật khẩu.";
    else if (missing.length) error = `Mật khẩu chưa đủ: ${missing.join(", ")}.`;
  } else if (kind === "confirm") {
    if (!value) error = "Vui lòng nhập lại mật khẩu.";
    else if (value !== signupFieldRefs.password.value) error = "Mật khẩu xác nhận không khớp.";
  }
  input.setAttribute("aria-invalid", error ? "true" : "false");
  if (report || value) {
    if (kind === "username") setFieldHint("signup-username-hint", error ? "error" : "ok", error || "Tên đăng nhập hợp lệ.");
    if (kind === "email") setFieldHint("signup-email-hint", error ? "error" : "ok", error || "Email hợp lệ.");
    if (kind === "password") setFieldHint("signup-password-hint", error ? "error" : "ok", error || "Mật khẩu đạt yêu cầu.");
    if (kind === "confirm") setFieldHint("signup-confirm-hint", error ? "error" : "ok", error || "Mật khẩu khớp.");
  }
  return error;
}

function validateSignupAll() {
  const checks = [
    ["username", validateSignupField("username", true)],
    ["email", validateSignupField("email", true)],
    ["password", validateSignupField("password", true)],
    ["confirm", validateSignupField("confirm", true)]
  ];
  const failed = checks.find(([, error]) => error);
  return failed ? { field: failed[0], message: failed[1] } : null;
}

Object.entries(signupFieldRefs).forEach(([kind, input]) => {
  if (!input) return;
  input.addEventListener("input", () => {
    validateSignupField(kind);
    if (kind === "password" && signupFieldRefs.confirm.value) validateSignupField("confirm");
  });
  input.addEventListener("blur", () => validateSignupField(kind, true));
});

document.querySelectorAll(".password-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordTarget || "password");
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    button.setAttribute("aria-pressed", String(!visible));
  });
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = document.querySelector("#username");
  const password = document.querySelector("#password");
  const remember = document.querySelector(".remember input");
  const feedback = document.querySelector("#form-feedback");

  if (!username.value.trim() || !password.value.trim()) {
    feedback.textContent = "Vui lòng nhập tên đăng nhập hoặc email và mật khẩu.";
    feedback.dataset.kind = "error";
    (!username.value.trim() ? username : password).focus();
    return;
  }

  const button = document.querySelector("#login-button");
  button.disabled = true;
  button.dataset.state = "loading";
  feedback.dataset.kind = "info";
  feedback.dataset.message = "loading";
  feedback.textContent = "Đang kiểm tra thông tin đăng nhập...";

  const result = await tryApi("/auth/login", {
    method: "POST",
    body: {
      identifier: username.value.trim(),
      password: password.value,
      remember: Boolean(remember && remember.checked)
    }
  });

  button.disabled = false;
  button.dataset.state = "ready";

  if (result && result.ok && result.payload && result.payload.user) {
    const displayName = result.payload.user.displayName || result.payload.user.username;
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "success";
    feedback.textContent = `Đăng nhập thành công. Đang mở không gian làm việc của ${displayName}...`;
    password.value = "";
    password.dispatchEvent(new Event("input"));
    window.location.assign(nextTarget());
    return;
  }

  if (!isApiUnavailable(result)) {
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "error";
    feedback.textContent = (result.payload && result.payload.message) || "Không thể đăng nhập. Vui lòng thử lại.";
    return;
  }

  feedback.dataset.message = "connected";
  feedback.dataset.kind = "error";
  feedback.textContent = "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = document.querySelector("#signup-username");
  const email = document.querySelector("#signup-email");
  const password = document.querySelector("#signup-password");
  const confirm = document.querySelector("#signup-confirm");
  const consent = document.querySelector("#signup-consent");
  const feedback = document.querySelector("#signup-feedback");

  const firstInvalid = validateSignupAll();
  if (firstInvalid) {
    feedback.textContent = firstInvalid.message;
    feedback.dataset.kind = "error";
    signupFieldRefs[firstInvalid.field]?.focus();
    return;
  }

  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.value.trim())) {
    feedback.textContent = "Tên đăng nhập phải gồm 3–32 ký tự chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.";
    feedback.dataset.kind = "error";
    username.focus();
    return;
  }

  if (!email.validity.valid || !email.value.trim()) {
    feedback.textContent = "Vui lòng nhập email hợp lệ.";
    feedback.dataset.kind = "error";
    email.focus();
    return;
  }

  if (password.value.length < 12 ||
      !/[a-z]/.test(password.value) ||
      !/[A-Z]/.test(password.value) ||
      !/\d/.test(password.value) ||
      !/[^\w\s]/.test(password.value)) {
    feedback.textContent = "Mật khẩu cần ít nhất 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.";
    feedback.dataset.kind = "error";
    password.focus();
    return;
  }

  if (password.value !== confirm.value) {
    feedback.textContent = "Mật khẩu xác nhận không khớp.";
    feedback.dataset.kind = "error";
    confirm.focus();
    return;
  }

  if (!consent.checked) {
    feedback.textContent = "Vui lòng đọc và đồng ý với chính sách dữ liệu và điều khoản.";
    feedback.dataset.kind = "error";
    consent.focus();
    return;
  }

  const button = document.querySelector("#signup-button");
  button.disabled = true;
  feedback.dataset.kind = "info";
  feedback.dataset.message = "loading";
  feedback.textContent = "Đang tạo tài khoản...";

  const result = await tryApi("/auth/register", {
    method: "POST",
    body: {
      username: username.value.trim(),
      email: email.value.trim(),
      password: password.value,
      consent: Boolean(consent.checked)
    }
  });
  button.disabled = false;

  if (result && result.ok) {
    pendingSignup = { username: username.value.trim(), email: email.value.trim() };
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "success";
    feedback.textContent = otpFeedbackText(
      result.payload,
      (otp) => `Tài khoản đã được tạo và đang chờ xác thực. Mã OTP (chế độ phát triển): ${otp}`,
      () => "Tài khoản đã được tạo và đang chờ xác thực. Vui lòng nhập mã OTP đã gửi tới email."
    );
    setSignupStep("otp");
    return;
  }

  pendingSignup = null;
  feedback.dataset.message = "connected";
  feedback.dataset.kind = "error";
  if (result && result.payload && result.payload.error === "account_conflict") {
    setFieldHint("signup-username-hint", "error", "Tên đăng nhập hoặc email này đã được sử dụng. Hãy chọn tên/email khác.");
  }
  feedback.textContent = result && !isApiUnavailable(result)
    ? (result.payload && result.payload.message) || "Không thể tạo tài khoản. Vui lòng thử lại."
    : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

function setSignupStep(step) {
  signupForm.hidden = step !== "details";
  signupOtpForm.hidden = step !== "otp";
  document.querySelectorAll("#signup-view > .separator, #signup-view > .social-buttons, #signup-view > .oauth-note, #signup-view > .signup-prompt").forEach((element) => {
    element.hidden = step === "otp";
  });
  document.querySelectorAll("[data-signup-step-indicator]").forEach((indicator) => {
    indicator.classList.toggle("is-active", indicator.dataset.signupStepIndicator === step);
  });
  if (step === "otp") signupOtpDigits[0]?.focus();
  if (step === "details") {
    document.querySelector("#signup-username")?.focus();
  }
}

signupOtpDigits.forEach((digit, index) => {
  digit.addEventListener("input", () => {
    digit.value = digit.value.replace(/\D/g, "").slice(0, 1);
    if (digit.value && index < signupOtpDigits.length - 1) {
      signupOtpDigits[index + 1].focus();
    }
  });
  digit.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !digit.value && index > 0) {
      signupOtpDigits[index - 1].focus();
    }
  });
  digit.addEventListener("paste", (event) => {
    event.preventDefault();
    const pasted = (event.clipboardData || window.clipboardData).getData("text").replace(/\D/g, "").slice(0, 6);
    pasted.split("").forEach((value, pasteIndex) => {
      if (signupOtpDigits[pasteIndex]) signupOtpDigits[pasteIndex].value = value;
    });
    signupOtpDigits[Math.min(pasted.length, 5)].focus();
  });
});

signupOtpForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const otp = Array.from(signupOtpDigits).map((digit) => digit.value).join("");
  const feedback = document.querySelector("#signup-feedback");
  if (!/^\d{6}$/.test(otp)) {
    feedback.textContent = "Vui lòng nhập đủ 6 số OTP.";
    feedback.dataset.kind = "error";
    signupOtpDigits[otp.length]?.focus();
    return;
  }

  if (!pendingSignup) {
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "error";
    feedback.textContent = "Phiên đăng ký đã hết. Vui lòng tạo tài khoản lại.";
    setSignupStep("details");
    return;
  }

  const otpButton = document.querySelector("#signup-otp-form .submit-button");
  if (otpButton) otpButton.disabled = true;
  const result = await tryApi("/auth/verify-otp", {
    method: "POST",
    body: { username: pendingSignup.username, email: pendingSignup.email, otp }
  });
  if (otpButton) otpButton.disabled = false;

  if (result && result.ok) {
    const verified = pendingSignup;
    pendingSignup = null;
    const loginFeedback = document.querySelector("#form-feedback");
    loginFeedback.dataset.message = "connected";
    loginFeedback.dataset.kind = "success";
    loginFeedback.textContent = `Xác thực email thành công. Tài khoản ${verified.username} đã được kích hoạt, hãy đăng nhập.`;
    navigateView("login");
    return;
  }

  feedback.dataset.message = "connected";
  feedback.dataset.kind = "error";
  feedback.textContent = result && !isApiUnavailable(result)
    ? (result.payload && result.payload.message) || "Không thể xác thực mã OTP."
    : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

document.querySelector("#signup-resend-otp").addEventListener("click", async () => {
  const resend = document.querySelector("#signup-resend-otp");
  const feedback = document.querySelector("#signup-feedback");
  resend.disabled = true;

  if (pendingSignup) {
    const result = await tryApi("/auth/resend-otp", {
      method: "POST",
      body: { username: pendingSignup.username, email: pendingSignup.email }
    });
    if (result && result.ok) {
      feedback.dataset.message = "connected";
      feedback.dataset.kind = "success";
      feedback.textContent = otpFeedbackText(
        result.payload,
        (otp) => `Đã gửi lại mã OTP (chế độ phát triển): ${otp}`,
        () => "Đã gửi lại mã OTP tới email của bạn."
      );
    } else {
      feedback.dataset.message = "connected";
      feedback.dataset.kind = "error";
      feedback.textContent = result && !isApiUnavailable(result)
        ? (result.payload && result.payload.message) || "Không thể gửi lại mã OTP."
        : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
    }
  } else {
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "error";
    feedback.textContent = "Chưa có yêu cầu đăng ký để gửi lại OTP.";
  }

  window.setTimeout(() => {
    resend.disabled = false;
  }, 60000);
});

const forgotEmailForm = document.querySelector("#forgot-email-form");
const forgotOtpForm = document.querySelector("#forgot-otp-form");
const forgotResetForm = document.querySelector("#forgot-reset-form");
const forgotFeedback = document.querySelector("#forgot-feedback");
const otpDigits = document.querySelectorAll(".otp-digit");

function setRecoveryStep(step) {
  forgotEmailForm.hidden = step !== "email";
  forgotOtpForm.hidden = step !== "otp";
  forgotResetForm.hidden = step !== "reset";

  document.querySelectorAll("[data-step-indicator]").forEach((indicator) => {
    const indicatorStep = indicator.dataset.stepIndicator;
    indicator.classList.toggle("is-active", indicatorStep === step);
  });

  if (step === "otp") {
    otpDigits[0].focus();
  }
  if (step === "reset") {
    document.querySelector("#reset-password").focus();
  }
}

forgotEmailForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.querySelector("#forgot-email");
  if (!email.validity.valid || !email.value.trim()) {
    forgotFeedback.textContent = "Vui lòng nhập email hợp lệ.";
    forgotFeedback.dataset.kind = "error";
    email.focus();
    return;
  }

  const result = await tryApi("/auth/password/forgot", {
    method: "POST",
    body: { email: email.value.trim() }
  });

  if (result && result.ok) {
    pendingReset = { email: email.value.trim(), resetToken: null };
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "success";
    forgotFeedback.textContent = otpFeedbackText(
      result.payload,
      (otp) => `Mã OTP khôi phục (chế độ phát triển): ${otp}`,
      () => "Nếu email tồn tại trong hệ thống, mã OTP khôi phục đã được gửi."
    );
    setRecoveryStep("otp");
    return;
  }

  pendingReset = null;
  forgotFeedback.dataset.message = "connected";
  forgotFeedback.dataset.kind = "error";
  forgotFeedback.textContent = result && !isApiUnavailable(result)
    ? (result.payload && result.payload.message) || "Không thể gửi yêu cầu khôi phục."
    : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

otpDigits.forEach((digit, index) => {
  digit.addEventListener("input", () => {
    digit.value = digit.value.replace(/\D/g, "").slice(0, 1);
    if (digit.value && index < otpDigits.length - 1) {
      otpDigits[index + 1].focus();
    }
  });
  digit.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !digit.value && index > 0) {
      otpDigits[index - 1].focus();
    }
  });
  digit.addEventListener("paste", (event) => {
    event.preventDefault();
    const pasted = (event.clipboardData || window.clipboardData).getData("text").replace(/\D/g, "").slice(0, 6);
    pasted.split("").forEach((value, pasteIndex) => {
      if (otpDigits[pasteIndex]) otpDigits[pasteIndex].value = value;
    });
    otpDigits[Math.min(pasted.length, 5)].focus();
  });
});

forgotOtpForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const otp = Array.from(otpDigits).map((digit) => digit.value).join("");
  if (!/^\d{6}$/.test(otp)) {
    forgotFeedback.textContent = "Vui lòng nhập đủ 6 số OTP.";
    forgotFeedback.dataset.kind = "error";
    otpDigits[otp.length]?.focus();
    return;
  }

  if (!pendingReset) {
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "error";
    forgotFeedback.textContent = "Phiên khôi phục đã hết. Vui lòng gửi lại yêu cầu.";
    setRecoveryStep("email");
    return;
  }

  const result = await tryApi("/auth/password/verify-otp", {
    method: "POST",
    body: { email: pendingReset.email, otp }
  });
  if (result && result.ok && result.payload && result.payload.resetToken) {
    pendingReset.resetToken = result.payload.resetToken;
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "success";
    forgotFeedback.textContent = "Mã OTP đã được xác nhận. Hãy nhập mật khẩu mới.";
    setRecoveryStep("reset");
    return;
  }
  forgotFeedback.dataset.message = "connected";
  forgotFeedback.dataset.kind = "error";
  forgotFeedback.textContent = result && !isApiUnavailable(result)
    ? (result.payload && result.payload.message) || "Không thể xác nhận mã OTP."
    : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

document.querySelector("#resend-otp").addEventListener("click", async (event) => {
  const resend = event.currentTarget;
  resend.disabled = true;

  if (pendingReset) {
    const result = await tryApi("/auth/password/forgot", {
      method: "POST",
      body: { email: pendingReset.email }
    });
    if (result && result.ok) {
      forgotFeedback.dataset.message = "connected";
      forgotFeedback.dataset.kind = "success";
      forgotFeedback.textContent = otpFeedbackText(
        result.payload,
        (otp) => `Mã OTP khôi phục mới (chế độ phát triển): ${otp}`,
        () => "Nếu email tồn tại trong hệ thống, mã OTP khôi phục đã được gửi lại."
      );
    } else {
      forgotFeedback.dataset.message = "connected";
      forgotFeedback.dataset.kind = "error";
      forgotFeedback.textContent = result && !isApiUnavailable(result)
        ? (result.payload && result.payload.message) || "Không thể gửi lại mã OTP."
        : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
    }
  } else {
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "error";
    forgotFeedback.textContent = "Chưa có yêu cầu khôi phục để gửi lại OTP.";
  }

  window.setTimeout(() => {
    resend.disabled = false;
  }, 3000);
});

forgotResetForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = document.querySelector("#reset-password");
  const confirm = document.querySelector("#reset-confirm");
  if (!password.value || password.value !== confirm.value) {
    forgotFeedback.textContent = "Mật khẩu mới và mật khẩu xác nhận phải giống nhau.";
    forgotFeedback.dataset.kind = "error";
    (!password.value ? password : confirm).focus();
    return;
  }

  if (!pendingReset || !pendingReset.resetToken) {
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "error";
    forgotFeedback.textContent = "Phiên khôi phục đã hết. Vui lòng gửi lại yêu cầu.";
    setRecoveryStep("email");
    return;
  }

  const result = await tryApi("/auth/password/reset", {
    method: "POST",
    body: {
      email: pendingReset.email,
      resetToken: pendingReset.resetToken,
      password: password.value
    }
  });
  if (result && result.ok) {
    pendingReset = null;
    forgotFeedback.dataset.message = "connected";
    forgotFeedback.dataset.kind = "success";
    forgotFeedback.textContent = "Mật khẩu đã được đặt lại. Hãy đăng nhập bằng mật khẩu mới.";
    return;
  }
  forgotFeedback.dataset.message = "connected";
  forgotFeedback.dataset.kind = "error";
  forgotFeedback.textContent = result && !isApiUnavailable(result)
    ? (result.payload && result.payload.message) || "Không thể đặt lại mật khẩu."
    : "Không thể kết nối máy chủ xác thực. Vui lòng thử lại sau.";
});

const oauthErrorMessages = {
  oauth_not_configured: "Phương thức đăng nhập xã hội này chưa được cấu hình trên máy chủ. Vui lòng dùng email và mật khẩu.",
  oauth_provider_unknown: "Nhà cung cấp đăng nhập không được hỗ trợ.",
  oauth_denied: "Bạn đã hủy hoặc từ chối đăng nhập xã hội. Vui lòng thử lại khi sẵn sàng.",
  oauth_code_missing: "Thiếu mã xác thực từ nhà cung cấp đăng nhập. Vui lòng thử lại.",
  oauth_state_invalid: "Phiên đăng nhập xã hội đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.",
  oauth_state_mismatch: "Không thể xác minh phiên đăng nhập xã hội. Vui lòng thử lại.",
  oauth_nonce_mismatch: "Không thể xác minh phiên Google. Vui lòng thử lại.",
  oauth_account_exists: "Email này đã có tài khoản USaD. Hãy đăng nhập bằng phương thức hiện có rồi liên kết tài khoản xã hội trong Không gian làm việc để xác minh quyền sở hữu.",
  oauth_email_missing: "Tài khoản xã hội không cung cấp email đã xác minh. Hãy cấp quyền email khi đăng nhập hoặc dùng phương thức khác.",
  oauth_identity_in_use: "Tài khoản xã hội này đã được liên kết với một tài khoản USaD khác.",
  oauth_link_session_mismatch: "Phiên liên kết không khớp với tài khoản đang đăng nhập. Vui lòng thử lại từ trang không gian làm việc.",
  oauth_token_invalid: "Nhà cung cấp đăng nhập trả về token không hợp lệ.",
  oauth_token_expired: "Token từ nhà cung cấp đăng nhập đã hết hạn. Vui lòng thử lại.",
  oauth_token_missing: "Không nhận được token truy cập từ nhà cung cấp đăng nhập.",
  oauth_id_token_invalid: "ID token của nhà cung cấp đăng nhập không hợp lệ.",
  oauth_id_token_expired: "ID token của nhà cung cấp đăng nhập đã hết hạn. Vui lòng thử lại.",
  oauth_profile_missing: "Không lấy được thông tin hồ sơ từ nhà cung cấp đăng nhập.",
  oauth_profile_invalid: "Thông tin hồ sơ từ nhà cung cấp đăng nhập không hợp lệ.",
  oauth_username_unavailable: "Không thể tạo tên đăng nhập cho tài khoản mới. Vui lòng thử lại sau.",
  admin_portal_required: "Tài khoản này không thể đăng nhập tại trang người dùng.",
  account_not_active: "Tài khoản hiện không thể đăng nhập. Vui lòng liên hệ hỗ trợ.",
  oauth_provider_error: "Nhà cung cấp đăng nhập trả về lỗi. Vui lòng thử lại.",
  oauth_provider_unreachable: "Không thể kết nối tới nhà cung cấp đăng nhập. Vui lòng thử lại sau.",
  oauth_failed: "Không thể hoàn tất đăng nhập xã hội. Vui lòng thử lại."
};

function oauthErrorMessage(code) {
  return oauthErrorMessages[code] || oauthErrorMessages.oauth_failed;
}

function setSocialFeedback(button, kind, message) {
  const activeView = button.closest("[data-auth-view]") || document.querySelector("[data-auth-view]:not([hidden])");
  const feedback = activeView ? activeView.querySelector(".form-feedback") : null;
  if (!feedback) return;
  feedback.dataset.message = "social";
  feedback.dataset.kind = kind;
  feedback.textContent = message;
}

async function loadOAuthProviders() {
  const buttons = document.querySelectorAll("[data-social]");
  if (!buttons.length) return;
  buttons.forEach((button) => button.classList.add("is-checking"));
  const result = await tryApi("/auth/oauth/providers");
  const providers = result && result.ok && result.payload && result.payload.providers
    ? result.payload.providers
    : {};
  buttons.forEach((button) => {
    const provider = button.dataset.provider || String(button.dataset.social || "").toLowerCase();
    const info = providers[provider];
    const enabled = Boolean(info && info.enabled);
    button.classList.remove("is-checking");
    button.classList.toggle("is-ready", enabled);
    button.classList.toggle("is-unavailable", !enabled);
    button.dataset.oauthEnabled = enabled ? "1" : "0";
    button.setAttribute("aria-disabled", String(!enabled));
    const label = (info && info.label) || button.dataset.social || provider;
    button.title = enabled
      ? `Đăng nhập bằng ${label}`
      : `${label} chưa được cấu hình trên máy chủ`;
  });
}

document.querySelectorAll("[data-social]").forEach((button) => {
  button.addEventListener("click", () => {
    const activeView = button.closest("[data-auth-view]") || document.querySelector("[data-auth-view]:not([hidden])");
    if (activeView && activeView.dataset.authView === "signup") {
      const consent = document.querySelector("#signup-consent");
      if (consent && !consent.checked) {
        setSocialFeedback(button, "error", "Vui lòng đồng ý chính sách dữ liệu và điều khoản trước khi tiếp tục.");
        consent.focus();
        return;
      }
    }

    const provider = button.dataset.provider || String(button.dataset.social || "").toLowerCase();
    const label = button.dataset.social || provider;
    if (button.dataset.oauthEnabled !== "1") {
      setSocialFeedback(button, "error", `Đăng nhập bằng ${label} chưa được cấu hình trên máy chủ. Vui lòng dùng email và mật khẩu.`);
      return;
    }

    setSocialFeedback(button, "info", `Đang chuyển tới ${label} để xác thực...`);
    document.querySelectorAll("[data-social]").forEach((other) => {
      other.classList.remove("is-checking");
      other.setAttribute("aria-disabled", "true");
      if (other !== button) other.disabled = true;
    });
    button.classList.add("is-checking");
    button.setAttribute("aria-busy", "true");
    window.location.assign(
      `/api/auth/oauth/${encodeURIComponent(provider)}/start?next=${encodeURIComponent(nextTarget())}`
    );
  });
});

function applyOAuthErrorFromQuery() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("oauth_error");
  if (!code) return;
  const feedback = document.querySelector("#form-feedback");
  if (feedback) {
    feedback.dataset.message = "connected";
    feedback.dataset.kind = "error";
    feedback.textContent = oauthErrorMessage(code);
  }
  setView("login", false);
  params.delete("oauth_error");
  const query = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
}

loadOAuthProviders();
applyOAuthErrorFromQuery();

(async () => {
  const result = await tryApi("/auth/session");
  if (result && result.ok && result.payload && result.payload.user) {
    window.location.replace(nextTarget());
  }
})();
