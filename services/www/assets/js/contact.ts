// Contact form submission. POSTs JSON same-origin to ENDPOINT, which the site
// Worker forwards to the contact API through a service binding
// (services/www/wrangler.jsonc), so the CSP's connect-src needs only 'self'.

// Turnstile's api.js (_partials/turnstile.html, explicit rendering) has run
// before this deferred script; render() adds the hidden cf-turnstile-response
// input to the form.
declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, params: { sitekey: string; size: string }): string;
      reset(widget?: string): void;
    };
    // Production only (js/posthog.ts). Never send what the visitor typed.
    posthog?: { capture(event: string, properties?: Record<string, unknown>): void };
  }
}

const ENDPOINT = "/api/contact";

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function resetTurnstile(): void {
  window.turnstile?.reset("#contact-turnstile");
}

function trackFailure(reason: "invalid_response" | "rejected" | "network", status?: number): void {
  window.posthog?.capture("contact_form_failed", { reason, status });
}

const form = document.getElementById("contact-form") as HTMLFormElement | null;

if (form) {
  const submitBtn = byId<HTMLButtonElement>("contact-submit");
  const submitText = byId("submit-text");
  const submitIcon = byId("submit-icon");
  const submitSpinner = byId("submit-spinner");
  const status = byId("contact-status");
  const successDiv = byId("contact-success");

  // The widget is rendered only when a Turnstile site key is configured.
  const widget = document.getElementById("contact-turnstile");
  const turnstileRequired = widget !== null;
  if (widget && window.turnstile) {
    // Flexible fills the box at exactly 65px tall but is never narrower than 300px;
    // below that, compact (150 x 140). The CSS reserves the same height per width,
    // and data-size pins it if the window is resized after rendering.
    const size = widget.clientWidth < 300 ? "compact" : "flexible";
    widget.dataset.size = size;
    window.turnstile.render(widget, { sitekey: widget.dataset.sitekey ?? "", size });
  }

  const setLoading = (loading: boolean): void => {
    submitBtn.disabled = loading;
    submitText.textContent = loading ? "$ sending..." : "$ send";
    // SVG elements have no `hidden` property, only the attribute.
    submitIcon.toggleAttribute("hidden", loading);
    submitSpinner.toggleAttribute("hidden", !loading);
  };

  // The status line is always rendered with its room reserved; only its text
  // changes, so a message never moves the page.
  const showError = (message: string): void => {
    status.textContent = message;
    status.dataset.tone = "error";
  };

  const hideError = (): void => {
    status.textContent = "";
    delete status.dataset.tone;
  };

  const isValidEmail = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const value = (id: string): string => byId<HTMLInputElement>(id).value.trim();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideError();

    const name = value("contact-name");
    const email = value("contact-email");
    const subject = value("contact-subject");
    const message = value("contact-message");
    const turnstileResponse = document.querySelector<HTMLInputElement>(
      '[name="cf-turnstile-response"]',
    );
    const turnstileToken = turnstileResponse ? turnstileResponse.value : "";

    // Validate required fields
    if (!name || !email || !message) {
      showError("Please fill in all required fields.");
      return;
    }

    // Validate email format
    if (!isValidEmail(email)) {
      showError("Please enter a valid email address.");
      return;
    }

    // Check Turnstile token if configured
    if (turnstileRequired && !turnstileToken) {
      showError("Please complete the captcha verification.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          subject: subject || undefined,
          message,
          turnstileToken,
        }),
      });

      let data: { success?: boolean; error?: string };
      try {
        data = await response.json();
      } catch {
        showError("Server returned an invalid response. Please try again.");
        resetTurnstile();
        trackFailure("invalid_response", response.status);
        return;
      }

      if (response.ok && data.success) {
        // The form stays in its grid cell, invisible, so the page keeps its
        // height; inert also stops a second send.
        form.inert = true;
        successDiv.hidden = false;
        successDiv.focus();
        window.posthog?.capture("contact_form_submitted");
      } else {
        showError(data.error || "Failed to send message. Please try again.");
        resetTurnstile();
        trackFailure("rejected", response.status);
      }
    } catch {
      showError("Network error. Please check your connection and try again.");
      resetTurnstile();
      trackFailure("network");
    } finally {
      setLoading(false);
      // Disabling the focused button dropped focus to <body>: hand it back after
      // a failure, so a keyboard user retries from where they were.
      if (!form.inert && document.activeElement === document.body) submitBtn.focus();
    }
  });
}

export {};
