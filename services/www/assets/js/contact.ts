// Contact form submission. POSTs JSON to the contact API, whose URL comes from
// the data-api-url attribute on this script's tag (params.apiUrl, set per
// environment by HUGO_PARAMS_APIURL). The same param feeds the CSP's
// connect-src in layouts/home._outputformat_headers_.txt.

// Turnstile's api.js (loaded from contact.html's head, implicit rendering)
// renders the widget into #contact-turnstile and adds the hidden
// cf-turnstile-response input to the form.
//
// Nothing here moves the layout: the Turnstile box, the status line and the
// sent panel have their space before this script runs (the "Contact form"
// rules in the theme's main.css).
declare global {
  interface Window {
    turnstile?: { reset(widget?: string): void };
    // Production only (js/posthog.ts). Never send what the visitor typed.
    posthog?: { capture(event: string, properties?: Record<string, unknown>): void };
  }
}

const apiUrl = (document.currentScript as HTMLScriptElement | null)?.dataset.apiUrl;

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

if (!apiUrl) {
  console.warn("Contact form: apiUrl is not configured (HUGO_PARAMS_APIURL)");
} else if (form) {
  const submitBtn = byId<HTMLButtonElement>("contact-submit");
  const submitText = byId("submit-text");
  const submitIcon = byId("submit-icon");
  const submitSpinner = byId("submit-spinner");
  const status = byId("contact-status");
  const stack = byId("contact");
  const successDiv = byId("contact-success");

  // The widget is rendered only when a Turnstile site key is configured.
  const turnstileRequired = document.getElementById("contact-turnstile") !== null;

  const setLoading = (loading: boolean): void => {
    submitBtn.disabled = loading;
    submitText.textContent = loading ? "$ sending..." : "$ send";
    // SVG elements have no `hidden` property, only the attribute.
    submitIcon.toggleAttribute("hidden", loading);
    submitSpinner.toggleAttribute("hidden", !loading);
  };

  // The status line is always in the layout; only its text changes.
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
      const response = await fetch(apiUrl, {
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
        // The sent panel takes the form's place in the same grid cell, and
        // the form stays there, faded out, invisible and inert, so the page
        // keeps its height. Focus moves to the panel, which reads it out.
        form.inert = true;
        stack.dataset.state = "sent";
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
    }
  });
}

export {};
