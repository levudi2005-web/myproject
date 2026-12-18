"use strict";

const languageButtons = document.querySelectorAll("[data-language]");
const themeButtons = document.querySelectorAll("button[data-theme]");
const authViews = document.querySelectorAll("[data-auth-view]");
const loginForm = document.querySelector("#login-form");
const signupForm = document.querySelector("#signup-form");

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("usad_theme", theme);
  themeButtons.forEach((button) => {
    const selected = button.dataset.theme === theme;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function setLanguage(language) {
  document.documentElement.lang = language;
  localStorage.setItem("usad_language", language);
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
      ? '<input id="signup-consent" type="checkbox" required><span class="checkmark" aria-hidden="true"></span><span>I have read and agree to the <a href="about.html#privacy" target="_blank" rel="noopener">Privacy Policy</a> and <a href="about.html" target="_blank" rel="noopener">Terms of Use</a>.</span>'
      : '<input id="signup-consent" type="checkbox" required><span class="checkmark" aria-hidden="true"></span><span>Tôi đã đọc và đồng ý với <a href="about.html#privacy" target="_blank" rel="noopener">Chính sách dữ liệu</a> và <a href="about.html" target="_blank" rel="noopener">Điều khoản sử dụng</a>.</span>';
  }
  document.querySelector("#forgot-email-form .submit-button").textContent = language === "en" ? "Send OTP" : "Gửi mã OTP";
  document.querySelector("#forgot-otp-form .submit-button").textContent = language === "en" ? "Verify OTP" : "Xác nhận OTP";
  document.querySelector("#resend-otp").textContent = language === "en" ? "Resend OTP" : "Gửi lại mã OTP";
  document.querySelector("#forgot-reset-form .submit-button").textContent = language === "en" ? "Reset password" : "Đặt lại mật khẩu";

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
  document.querySelector('[data-theme="light"] span').textContent = text.light;
  document.querySelector('[data-theme="dark"] span').textContent = text.dark;
  document.querySelector("#login-button").dataset.state = "ready";
}

function getView() {
  const hash = window.location.hash.slice(1);
  return ["signup", "forgot-password"].includes(hash) ? hash : "login";
}

function setView(view, focus = true) {
  authViews.forEach((authView) => {
    authView.hidden = authView.dataset.authView !== view;
  });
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
}

document.querySelectorAll("[data-auth-link]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    navigateView(link.dataset.authLink);
  });
});

window.addEventListener("popstate", () => setView(getView()));

themeButtons.forEach((button) => button.addEventListener("click", () => setTheme(button.dataset.theme)));
languageButtons.forEach((button) => button.addEventListener("click", () => setLanguage(button.dataset.language)));

setTheme(localStorage.getItem("usad_theme") === "dark" ? "dark" : "light");
setLanguage(localStorage.getItem("usad_language") === "en" ? "en" : "vi");
setView(getView(), false);

document.querySelectorAll(".input-wrap input").forEach((input) => {
  const update = () => input.closest(".input-wrap").dataset.filled = String(input.value.length > 0);
  input.addEventListener("input", update);
  update();
});

document.querySelectorAll(".password-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.passwordTarget || "password");
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    button.setAttribute("aria-pressed", String(!visible));
  });
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const username = document.querySelector("#username");
  const password = document.querySelector("#password");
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
  feedback.textContent = "Đang mô phỏng đăng nhập...";

  window.setTimeout(() => {
    button.disabled = false;
    button.dataset.state = "ready";
    feedback.dataset.kind = "success";
    feedback.textContent = "Hoàn tất mô phỏng. Không có tài khoản thật.";
  }, 800);
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const password = document.querySelector("#signup-password");
  const confirm = document.querySelector("#signup-confirm");
  const consent = document.querySelector("#signup-consent");
  const feedback = document.querySelector("#signup-feedback");

  if (!consent.checked) {
    feedback.textContent = "Vui lòng đọc và đồng ý với chính sách dữ liệu và điều khoản.";
    feedback.dataset.kind = "error";
    consent.focus();
    return;
  }

  if (password.value !== confirm.value) {
    feedback.textContent = "Mật khẩu xác nhận không khớp.";
    feedback.dataset.kind = "error";
    confirm.focus();
    return;
  }

  feedback.textContent = "Biểu mẫu đăng ký demo đã hợp lệ.";
  feedback.dataset.kind = "success";
  localStorage.setItem("usad_signup_consent", JSON.stringify({
    acceptedAt: new Date().toISOString(),
    policyVersion: "2026-01",
    scope: "account-registration"
  }));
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

forgotEmailForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const email = document.querySelector("#forgot-email");
  if (!email.validity.valid || !email.value.trim()) {
    forgotFeedback.textContent = "Vui lòng nhập email hợp lệ.";
    forgotFeedback.dataset.kind = "error";
    email.focus();
    return;
  }
  forgotFeedback.textContent = "Mã OTP demo đã được mô phỏng cho email này.";
  forgotFeedback.dataset.kind = "success";
  setRecoveryStep("otp");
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

forgotOtpForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const otp = Array.from(otpDigits).map((digit) => digit.value).join("");
  if (!/^\d{6}$/.test(otp)) {
    forgotFeedback.textContent = "Vui lòng nhập đủ 6 số OTP.";
    forgotFeedback.dataset.kind = "error";
    otpDigits[otp.length]?.focus();
    return;
  }
  forgotFeedback.textContent = "Mã OTP đã được xác nhận.";
  forgotFeedback.dataset.kind = "success";
  setRecoveryStep("reset");
});

document.querySelector("#resend-otp").addEventListener("click", (event) => {
  const resend = event.currentTarget;
  resend.disabled = true;
  forgotFeedback.textContent = "Mã OTP demo mới đã được gửi lại.";
  forgotFeedback.dataset.kind = "success";
  window.setTimeout(() => {
    resend.disabled = false;
  }, 3000);
});

forgotResetForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const password = document.querySelector("#reset-password");
  const confirm = document.querySelector("#reset-confirm");
  if (!password.value || password.value !== confirm.value) {
    forgotFeedback.textContent = "Mật khẩu mới và mật khẩu xác nhận phải giống nhau.";
    forgotFeedback.dataset.kind = "error";
    (!password.value ? password : confirm).focus();
    return;
  }
  forgotFeedback.textContent = "Mật khẩu đã được đặt lại trong mô phỏng.";
  forgotFeedback.dataset.kind = "success";
});

document.querySelectorAll("[data-social]").forEach((button) => {
  button.addEventListener("click", () => {
    const activeView = document.querySelector("[data-auth-view]:not([hidden])");
    const feedback = activeView.querySelector(".form-feedback");
    if (feedback) {
      if (activeView.dataset.authView === "signup") {
        const consent = document.querySelector("#signup-consent");
        if (!consent.checked) {
          feedback.dataset.kind = "error";
          feedback.textContent = "Vui lòng đồng ý chính sách dữ liệu và điều khoản trước khi tiếp tục.";
          consent.focus();
          return;
        }
      }
      feedback.dataset.kind = "info";
      feedback.dataset.message = "social";
      feedback.textContent = `Đăng nhập bằng ${button.dataset.social} là phương thức demo chưa được kết nối.`;
    }
  });
});
