(function () {
  "use strict";

  var config = window.LANDING_CONFIG || {};
  var NAME = config.PRODUCT_NAME || "Archtide";
  var PLACEHOLDER = "YOUR_FORM_ID";

  // --- Product name: fill every placeholder from config.js ---
  var botSlug = NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  document.querySelectorAll("[data-name]").forEach(function (el) { el.textContent = NAME; });
  document.querySelectorAll("[data-name-bot]").forEach(function (el) { el.textContent = botSlug; });
  document.querySelectorAll("[data-name-check]").forEach(function (el) { el.textContent = NAME + " / rules"; });
  if (config.ACTION_SLUG) {
    document.querySelectorAll("[data-slug]").forEach(function (el) { el.textContent = config.ACTION_SLUG; });
  }
  document.title = document.title.replace("Archtide", NAME);

  // --- Demo: pause/play the 14 s loop ---
  var demo = document.querySelector("[data-demo]");
  var toggle = document.querySelector("[data-demo-toggle]");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function syncToggle() {
    // With reduced motion the demo is already static, so the button has nothing to do.
    toggle.hidden = reduced.matches;
  }
  if (demo && toggle) {
    syncToggle();
    if (reduced.addEventListener) reduced.addEventListener("change", syncToggle);
    toggle.addEventListener("click", function () {
      var paused = demo.classList.toggle("is-paused");
      toggle.setAttribute("aria-pressed", String(paused));
      toggle.textContent = paused ? "Play animation" : "Pause animation";
    });
    // ?still renders the final frame, handy for static screenshots.
    if (/[?&]still\b/.test(location.search)) toggle.click();
  }

  // --- "Request early access" preselects a role ---
  document.querySelectorAll("[data-role-pick]").forEach(function (link) {
    link.addEventListener("click", function () {
      var select = document.getElementById("role");
      if (select && !select.value) select.value = link.getAttribute("data-role-pick");
    });
  });

  // --- Waitlist form ---
  var form = document.querySelector("[data-waitlist]");
  if (!form) return;
  var endpoint = config.WAITLIST_ENDPOINT || "";
  form.action = endpoint;

  var email = form.querySelector("#email");
  var error = form.querySelector("#email-error");
  var status = form.querySelector("[data-status]");
  var submit = form.querySelector("[data-submit]");
  var touched = false;

  function emailProblem() {
    var value = email.value.trim();
    if (!value) return "Enter your email so we can tell you when it’s ready.";
    if (!email.checkValidity()) return "Enter an email in the format name@company.com.";
    return "";
  }
  function showFieldError(message) {
    error.textContent = message;
    error.hidden = !message;
    email.setAttribute("aria-invalid", message ? "true" : "false");
  }
  function showStatus(kind, message) {
    status.className = "form__status is-" + kind;
    status.textContent = message;
    status.hidden = false;
  }

  // Validate on blur; once shown, clear the error as soon as the input is valid.
  email.addEventListener("blur", function () {
    if (email.value.trim()) { touched = true; showFieldError(emailProblem()); }
  });
  email.addEventListener("input", function () {
    if (touched && !emailProblem()) showFieldError("");
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    touched = true;
    var problem = emailProblem();
    showFieldError(problem);
    if (problem) { email.focus(); return; }

    if (!endpoint || endpoint.indexOf(PLACEHOLDER) !== -1) {
      showStatus("error", "The waitlist isn’t connected yet. Set WAITLIST_ENDPOINT in config.js to your Formspree form URL.");
      return;
    }

    submit.disabled = true;
    submit.textContent = "Joining…";
    status.hidden = true;

    fetch(endpoint, {
      method: "POST",
      body: new FormData(form),
      headers: { Accept: "application/json" },
    })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        var address = email.value.trim();
        form.reset();
        touched = false;
        showStatus("ok", "You’re on the waitlist. We’ll email " + address + " when the Action is ready.");
      })
      .catch(function () {
        showStatus("error", "Your email didn’t reach the waitlist. Check your connection and select Join the waitlist again.");
      })
      .then(function () {
        submit.disabled = false;
        submit.textContent = "Join the waitlist";
      });
  });
})();
