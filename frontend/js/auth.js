// ReUseHub - Backend Connected Authentication
// Updated to use same-origin /api, HttpOnly session cookie (no localStorage tokens),
// and optional first-run admin setup when no ADMIN_PASSWORD is configured on the server.

const $ = (id) => document.getElementById(id);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function setError(inputId, message) {
  const input = $(inputId);
  if (!input) return;

  const error = $(inputId + "-error");
  const field = input.closest(".field");

  if (error) error.textContent = message;
  if (field) field.classList.toggle("invalid", message !== "");

  input.setAttribute("aria-invalid", message !== "");
}

function setUpPasswordToggle(buttonId, inputId) {
  const button = $(buttonId);
  const input = $(inputId);
  if (!button || !input) return;

  button.addEventListener("click", () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    button.setAttribute("aria-label", hidden ? "Hide password" : "Show password");
  });
}

async function apiRequest(endpoint, data) {
  return window.ReUseHub.apiFetch(endpoint, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

function showMessage(messageElement, message, success = false) {
  if (!messageElement) return;
  messageElement.className = "form-message";
  if (success) messageElement.classList.add("ok");
  messageElement.textContent = message;
}

// ---------------- LOGIN ----------------

const loginForm = $("login-form");

if (loginForm) {
  setUpPasswordToggle("toggle-password", "password");

  const loginAs = () =>
    document.querySelector("input[name='login_as']:checked")?.value || "user";

  let setupStatus = { needs_admin_setup: false, admin_email: "admin@reusehub.example" };
  let setupBox = null;

  function renderAdminSetupBox() {
    if (!setupBox) {
      setupBox = document.createElement("div");
      setupBox.id = "admin-setup-box";
      setupBox.style.cssText =
        "margin-top:16px;padding:14px;border-radius:20px;background:#E8F0E5;text-align:left;font-size:0.9rem;";

      const title = document.createElement("strong");
      title.textContent = "First-time Admin Setup";
      const info = document.createElement("p");
      info.style.margin = "6px 0 10px";
      info.textContent =
        "Set a password once for " +
        setupStatus.admin_email +
        " to unlock the Admin Dashboard.";

      const input = document.createElement("input");
      input.type = "password";
      input.id = "setup-admin-password";
      input.placeholder = "Choose admin password (min 8 chars)";
      input.style.cssText =
        "width:100%;padding:10px 14px;border:2px solid #DDE5DA;border-radius:24px;background:#fff;margin-bottom:8px;font:inherit;";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-green";
      btn.style.width = "100%";
      btn.textContent = "Claim Admin Account";

      const msg = document.createElement("p");
      msg.style.marginTop = "6px";
      msg.style.fontWeight = "700";

      btn.addEventListener("click", async () => {
        const pw = input.value;
        if (!pw || pw.length < 8) {
          msg.style.color = "#B5483A";
          msg.textContent = "Use at least 8 characters.";
          return;
        }
        btn.disabled = true;
        try {
          const res = await apiRequest("/auth/setup-admin", { password: pw });
          setupStatus.needs_admin_setup = false;
          setupBox.hidden = true;
          $("email").value = res.email || setupStatus.admin_email;
          $("password").value = pw;
          showMessage($("form-message"), "Admin password saved! You can now log in.", true);
        } catch (err) {
          msg.style.color = "#B5483A";
          msg.textContent = err.message;
          btn.disabled = false;
        }
      });

      setupBox.append(title, info, input, btn, msg);
      loginForm.after(setupBox);
    }
    setupBox.hidden = !(loginAs() === "admin" && setupStatus.needs_admin_setup);
  }

  function updateWording() {
    const admin = loginAs() === "admin";
    $("login-lead").textContent = admin
      ? "Admin login: keep the community safe and tidy 🛡️"
      : "Let’s continue our journey towards a greener tomorrow ♡";
    $("login-button").textContent = admin ? "Log In as Admin ›" : "Log In ›";
    $("signup-line").hidden = admin;
    if (setupBox) {
      setupBox.hidden = !(admin && setupStatus.needs_admin_setup);
    }
  }

  document.querySelectorAll("input[name='login_as']").forEach((radio) => {
    radio.addEventListener("change", updateWording);
  });

  updateWording();

  // Check if first-time admin setup is available (no hardcoded password in code)
  window.ReUseHub.apiFetch("/auth/setup-status")
    .then((res) => {
      if (res && res.needs_admin_setup) {
        setupStatus = res;
        renderAdminSetupBox();
      }
    })
    .catch(() => {});

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = $("email").value.trim().toLowerCase();
    const password = $("password").value;
    const role = loginAs();

    let valid = true;
    if (!email) {
      setError("email", "Please enter your email.");
      valid = false;
    } else if (!emailPattern.test(email)) {
      setError("email", "Please enter a valid email.");
      valid = false;
    } else {
      setError("email", "");
    }

    if (!password) {
      setError("password", "Please enter your password.");
      valid = false;
    } else {
      setError("password", "");
    }

    const message = $("form-message");
    if (!valid) {
      showMessage(message, "");
      return;
    }

    const button = $("login-button");
    button.disabled = true;
    button.textContent = "Please wait...";

    try {
      const result = await apiRequest("/auth/login", {
        email,
        password,
        login_as: role,
      });

      showMessage(message, result.message || "Login successful! Redirecting...", true);
      window.location.href =
        result.user.role === "admin" ? "admin.html" : "dashboard.html";
    } catch (error) {
      showMessage(message, error.message);
      button.disabled = false;
      updateWording();
    }
  });
}

// ---------------- REGISTRATION ----------------

const registerForm = $("register-form");

if (registerForm) {
  setUpPasswordToggle("toggle-password", "password");
  setUpPasswordToggle("toggle-confirm", "confirm-password");

  const phonePattern = /^\+?\d{10,15}$/;

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const fullName = $("full-name").value.trim();
    const email = $("email").value.trim().toLowerCase();
    const phone = $("phone").value.trim();
    const password = $("password").value;
    const confirmPassword = $("confirm-password").value;

    let valid = true;
    function check(inputId, isOk, errorMessage) {
      setError(inputId, isOk ? "" : errorMessage);
      if (!isOk) valid = false;
    }

    check("full-name", fullName.length >= 2 && fullName.length <= 100, "Please enter a valid full name.");
    check("email", emailPattern.test(email), "Please enter a valid email.");

    const phoneDigits = phone.replace(/[\s\-()]/g, "");
    check("phone", phonePattern.test(phoneDigits), "Please enter a valid phone number.");
    check(
      "password",
      password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password),
      "Use at least 8 characters, with a letter and a number."
    );
    check(
      "confirm-password",
      confirmPassword !== "" && confirmPassword === password,
      "The passwords do not match."
    );

    const message = $("form-message");
    if (!valid) {
      showMessage(message, "");
      return;
    }

    const button = registerForm.querySelector("button[type='submit']");
    if (button) {
      button.disabled = true;
      button.textContent = "Please wait...";
    }

    try {
      const result = await apiRequest("/auth/register", {
        full_name: fullName,
        email,
        phone: phoneDigits,
        password,
      });

      showMessage(message, result.message || "Registration successful! Please log in.", true);
      setTimeout(() => {
        window.location.href = "login.html";
      }, 900);
    } catch (error) {
      showMessage(message, error.message);
      if (button) {
        button.disabled = false;
        button.textContent = "Create Account ›";
      }
    }
  });
}
