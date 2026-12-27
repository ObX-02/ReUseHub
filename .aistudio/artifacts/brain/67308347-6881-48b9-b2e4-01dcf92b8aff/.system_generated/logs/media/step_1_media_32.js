
// ReUseHub - Backend Connected Authentication
// Student 2A - Backend Integration

const API_BASE_URL = "http://127.0.0.1:5000/api";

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
    button.setAttribute(
      "aria-label",
      hidden ? "Hide password" : "Show password"
    );
  });
}

async function apiRequest(endpoint, data) {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.message || "Something went wrong.");
  }

  return result;
}

function showMessage(messageElement, message, success = false) {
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

  function updateWording() {
    const admin = loginAs() === "admin";

    $("login-lead").textContent = admin
      ? "Admin login: keep the community safe and tidy 🛡️"
      : "Let's continue our journey towards a greener tomorrow ♡";

    $("login-button").textContent = admin
      ? "Log In as Admin ›"
      : "Log In ›";

    $("signup-line").hidden = admin;
  }

  document.querySelectorAll("input[name='login_as']").forEach((radio) => {
    radio.addEventListener("change", updateWording);
  });

  updateWording();

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = $("email").value.trim();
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
        login_as: role
      });

      localStorage.setItem("reusehub_token", result.token);
      localStorage.setItem(
        "reusehub_user",
        JSON.stringify(result.user)
      );

      showMessage(
        message,
        result.message || "Login successful! Redirecting...",
        true
      );

      window.location.href =
        result.user.role === "admin"
          ? "admin.html"
          : "dashboard.html";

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
    const email = $("email").value.trim();
    const phone = $("phone").value.trim();
    const password = $("password").value;
    const confirmPassword = $("confirm-password").value;

    let valid = true;

    function check(inputId, isOk, errorMessage) {
      setError(inputId, isOk ? "" : errorMessage);
      if (!isOk) valid = false;
    }

    check(
      "full-name",
      fullName.length >= 2 && fullName.length <= 100,
      "Please enter a valid full name."
    );

    check(
      "email",
      emailPattern.test(email),
      "Please enter a valid email."
    );

    const phoneDigits = phone.replace(/[\s\-()]/g, "");

    check(
      "phone",
      phonePattern.test(phoneDigits),
      "Please enter a valid phone number."
    );

    check(
      "password",
      password.length >= 8 &&
        /[A-Za-z]/.test(password) &&
        /\d/.test(password),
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

    const button = registerForm.querySelector(
      "button[type='submit']"
    );

    if (button) {
      button.disabled = true;
      button.textContent = "Please wait...";
    }

    try {
      const result = await apiRequest("/auth/register", {
        full_name: fullName,
        email,
        phone: phoneDigits,
        password
      });

      showMessage(
        message,
        result.message || "Registration successful! Please log in.",
        true
      );

      setTimeout(() => {
        window.location.href = "login.html";
      }, 1200);

    } catch (error) {
      showMessage(message, error.message);

      if (button) {
        button.disabled = false;
        button.textContent = "Sign Up ›";
      }
    }
  });
}
