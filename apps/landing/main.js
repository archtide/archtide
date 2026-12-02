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

  // --- Copy buttons ---
  document.querySelectorAll("[data-copy]").forEach(function (button) {
    var target = document.querySelector(button.getAttribute("data-copy"));
    var live = button.parentNode.querySelector("[data-copy-status]");
    var timer;
    function done(ok) {
      button.textContent = ok ? "Copied" : "Press Ctrl+C to copy";
      button.classList.toggle("is-done", ok);
      if (live) live.textContent = ok ? "Copied the workflow to the clipboard" : "Copy failed. Select the text and press Ctrl+C.";
      clearTimeout(timer);
      timer = setTimeout(function () {
        button.textContent = "Copy";
        button.classList.remove("is-done");
        if (live) live.textContent = "";
      }, 2000);
    }
    function fallback(text) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(area);
      done(ok);
    }
    button.addEventListener("click", function () {
      if (!target) return;
      var text = target.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(text); });
      } else {
        fallback(text);
      }
    });
  });

  // --- Waitlist: one switch, config.js only ---
  // An empty endpoint or the YOUR_FORM_ID placeholder means "not configured":
  // show the early-access actions instead of a form that cannot save anything.
  var endpoint = (config.WAITLIST_ENDPOINT || "").trim();
  var configured = endpoint !== "" && endpoint.indexOf(PLACEHOLDER) === -1;
  document.documentElement.setAttribute("data-waitlist-state", configured ? "form" : "early-access");

  var earlyBlock = document.querySelector("[data-early-access]");
  var earlyCopy = document.querySelector("[data-early-copy]");
  var formCopy = document.querySelector("[data-form-copy]");
  var heading = document.querySelector("[data-waitlist-title]");
  var form = document.querySelector("[data-waitlist]");
  if (earlyBlock) earlyBlock.hidden = configured;
  if (earlyCopy) earlyCopy.hidden = configured;
  if (formCopy) formCopy.hidden = !configured;
  if (heading) heading.textContent = configured ? "Get on the waitlist" : "Early access";
  if (form) form.hidden = !configured;
  if (!form || !configured) return;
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
