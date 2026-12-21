import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { cors } from "hono/cors";
import { createFactory, createMiddleware } from "hono/factory";
import { html } from "hono/html";
import { methodNotAllowed } from "hono/method-not-allowed";
import { validator } from "hono/validator";
import { Resend } from "resend";

// What every route needs: the gate after `cors` answers 503 CONFIG_ERROR
// without it. Feature credentials are deliberately left out: a bare deploy
// degrades one feature at a time (the form alone answers 503 without Resend, and
// runs without a captcha when Turnstile is unset), so they must never 503 the
// GET / the deploy checks. Local dev sets ALLOWED_ORIGIN in package.json's dev script.
const REQUIRED_ENV_VARS = ["ALLOWED_ORIGIN"] as const;

// Bindings come from wrangler.jsonc via `wrangler types` (cf-typegen); the rest
// are per-deploy vars and optional secrets, which wrangler cannot know.
type Env = {
  Bindings: Cloudflare.ProductionEnv &
    Record<(typeof REQUIRED_ENV_VARS)[number], string> & {
      // Contact form (all three needed together, or POST / returns 503)
      RESEND_API_KEY?: string;
      TO_EMAIL?: string;
      FROM_EMAIL?: string;
      // Bot gate (optional: unset means submissions are accepted uncaptcha'd)
      TURNSTILE_SECRET_KEY?: string;
    };
};

interface ContactFormData {
  name: string;
  email: string;
  subject?: string;
  message: string;
  turnstileToken: string;
}

interface TurnstileVerifyResponse {
  success: boolean;
  "error-codes"?: string[];
  challenge_ts?: string;
  hostname?: string;
}

// Cloudflare's published test secrets (1x passes, 2x fails, 3x is a spent
// token). siteverify answers them with hostname "example.com" whatever page the
// widget ran on. https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const TURNSTILE_TEST_SECRET = /^[123]x0{31}AA$/;

// siteverify error codes that blame our request or Cloudflare, not the token.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
const SITEVERIFY_FAULTS = new Set([
  "internal-error",
  "missing-input-secret",
  "invalid-input-secret",
  "bad-request",
]);

// Turnstile's documented maximum token length.
const MAX_TOKEN_LENGTH = 2048;

// Validate Turnstile token
async function verifyTurnstile(
  token: string,
  secretKey: string,
  ip: string | null,
  expectedHostname: string,
): Promise<"ok" | "expired" | "rejected"> {
  const formData = new URLSearchParams();
  formData.append("secret", secretKey);
  formData.append("response", token);
  if (ip) {
    formData.append("remoteip", ip);
  }

  // Any siteverify failure, a hang (fetch has no timeout of its own) included, is
  // a fault on our side or Cloudflare's, never the visitor's: 502, logged. That
  // covers the codes that blame the request itself, a wrong or rotated secret
  // among them. The attached `res` keeps this message, which app.onError would
  // replace for a bare 5xx.
  let result: TurnstileVerifyResponse;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formData,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`siteverify answered ${response.status}`);
    result = (await response.json()) as TurnstileVerifyResponse;
    const fault = result["error-codes"]?.find((code) => SITEVERIFY_FAULTS.has(code));
    if (fault) throw new Error(`siteverify answered ${fault}`);
  } catch (err) {
    console.error("Turnstile siteverify failed:", err);
    const message = "Captcha verification is unavailable. Please try again later.";
    throw new HTTPException(502, { message, res: Response.json({ error: message }) });
  }

  if (!result.success) {
    console.warn("Turnstile rejected the token:", result["error-codes"]);
    // Tokens are single-use and live 300 s: the commonest rejection is a slow
    // typist or a resend, which solving the widget again fixes.
    return result["error-codes"]?.includes("timeout-or-duplicate") ? "expired" : "rejected";
  }

  // A token is only proof of a solved challenge, not of *where* it was solved.
  // Without this, a token minted on any other property sharing this sitekey
  // verifies here. Only the test secrets, which report a fixed hostname, skip it.
  if (!TURNSTILE_TEST_SECRET.test(secretKey) && result.hostname !== expectedHostname) {
    console.warn("Turnstile token solved on another hostname:", result.hostname);
    return "rejected";
  }

  return "ok";
}

// Validate email format
function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// Longest value accepted for each field, after trimming; equal to the form's
// maxlength (layouts/contact.html). Enforced before the Turnstile call so an
// oversized field is rejected without spending a verification.
const LIMITS = { name: 100, email: 254, subject: 200, message: 5000 } as const;

// The whole body: the message at 4 UTF-8 bytes a character plus the other
// fields and the Turnstile token.
const MAX_BODY_BYTES = 32 * 1024;

// Collapse a value onto one line. It ends up in the Subject header, where
// CR/LF is header injection (`Subject: x\r\nBcc: ...`).
function oneLine(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Build HTML email content. `html` escapes every interpolated value.
function buildHtmlContent(name: string, email: string, subject: string | null, message: string) {
  return html` <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            line-height: 1.6;
            color: #334155;
          }
          .container {
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
          }
          .header {
            background: linear-gradient(135deg, #3b82f6, #8b5cf6);
            padding: 30px;
            border-radius: 12px 12px 0 0;
          }
          .header h1 {
            color: white;
            margin: 0;
            font-size: 24px;
          }
          .content {
            background: #f8fafc;
            padding: 30px;
            border: 1px solid #e2e8f0;
            border-top: none;
            border-radius: 0 0 12px 12px;
          }
          .field {
            margin-bottom: 20px;
          }
          .field strong {
            color: #3b82f6;
          }
          .message {
            background: white;
            padding: 20px;
            border-radius: 8px;
            border: 1px solid #e2e8f0;
            white-space: pre-wrap;
          }
          .footer {
            margin-top: 20px;
            padding-top: 20px;
            border-top: 1px solid #e2e8f0;
            font-size: 12px;
            color: #64748b;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>New Contact Form Submission</h1>
          </div>
          <div class="content">
            <div class="field">
              <p><strong>Name:</strong> ${name}</p>
            </div>
            <div class="field">
              <p><strong>Email:</strong> <a href="mailto:${email}">${email}</a></p>
            </div>
            ${
              subject
                ? html`<div class="field">
                    <p><strong>Subject:</strong> ${subject}</p>
                  </div>`
                : ""
            }
            <div class="field">
              <p><strong>Message:</strong></p>
              <div class="message">${message}</div>
            </div>
            <div class="footer">
              <p>This message was sent via the contact form on gatezh.com</p>
            </div>
          </div>
        </div>
      </body>
    </html>`;
}

// Build plain text email content
function buildTextContent(
  name: string,
  email: string,
  subject: string | undefined,
  message: string,
): string {
  return `New Contact Form Submission

Name: ${name}
Email: ${email}
${subject ? `Subject: ${subject}\n` : ""}
Message:
${message}

---
This message was sent via the contact form on gatezh.com`;
}

const app = new Hono<Env>();

// Answers ALLOWED_ORIGIN only (local dev sets it to the www dev server). That
// also keeps other sites out: their JSON POST needs a preflight, which fails,
// and a body sent without one is never parsed. No Origin check: scripts forge it.
app.use(
  "*",
  cors({
    origin: (_origin, c) => c.env.ALLOWED_ORIGIN,
    allowMethods: ["POST", "OPTIONS"],
    allowHeaders: ["Content-Type"],
    maxAge: 86400,
  }),
);

// Missing config fails every request loudly instead of deep inside a handler.
// After `cors`, which answers preflights itself and sets its headers before
// calling next(), so a preflight never reaches this. Names go to the log, never
// to the response, and never a value.
app.use("*", async (c, next) => {
  const missing = REQUIRED_ENV_VARS.filter((name) => !c.env[name]);
  if (missing.length > 0) {
    console.error("[env] missing required vars:", missing.join(", "));
    return c.json({ error: "Service unavailable", code: "CONFIG_ERROR" }, 503);
  }
  await next();
});

// A known path with an unsupported method is 405 with the `Allow` header
// RFC 9110 requires, built from the routes below. Registered after `cors` so
// the 405 still carries CORS headers and preflights never reach it.
app.use(
  methodNotAllowed({
    app,
    onMethodNotAllowed: (c, methods) =>
      c.json({ error: "Method not allowed" }, 405, { Allow: methods.join(", ") }),
  }),
);

// Refuses an oversized body from its Content-Length, or once the stream passes
// the cap, before anything reads it.
const bodyCap = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json({ error: "Message is too large." }, 413),
});

// The CONTACT_RATE_LIMIT `period` in wrangler.jsonc; the binding does not expose it.
const RATE_LIMIT_PERIOD_SECONDS = 60;

// Turnstile proves a person solved a challenge, not how many messages they may
// send: a solving service turns each token into an email. Checked before the
// body and Turnstile, so a flood spends neither. CF-Connecting-IP is set by
// Cloudflare's edge on every request, and this Worker is only reachable
// through it, so a client cannot choose its own key. Without an IP there is no
// key (a constant would pool every such caller), and a limiter outage must not
// take the form down: both skip the limit.
const rateLimited = createMiddleware<Env>(async (c, next) => {
  const ip = c.req.header("CF-Connecting-IP");
  const limiter = c.env.CONTACT_RATE_LIMIT;
  if (ip && limiter) {
    try {
      const { success } = await limiter.limit({ key: `contact:${ip}` });
      if (!success) {
        return c.json({ error: "Too many messages. Please wait a minute and try again." }, 429, {
          "Retry-After": String(RATE_LIMIT_PERIOD_SECONDS),
        });
      }
    } catch (err) {
      console.error("Rate limiter failed, letting the request through:", err);
    }
  }
  await next();
});

// Checks the body before the handler runs. Malformed JSON is answered with a
// 400 by the validator itself. A body not declared as JSON is never parsed: it
// arrives here as {} and fails the required-fields check.
const contactForm = validator("json", (value, c) => {
  const { name, email, subject, message, turnstileToken } = value ?? {};
  const fields = { name, email, subject, message, turnstileToken };

  if (Object.values(fields).some((v) => v !== undefined && typeof v !== "string")) {
    return c.json({ error: "Invalid request body" }, 400);
  }
  const raw = fields as Partial<ContactFormData>;
  const data: ContactFormData = {
    name: raw.name?.trim() ?? "",
    email: raw.email?.trim() ?? "",
    subject: raw.subject?.trim() || undefined,
    message: raw.message?.trim() ?? "",
    turnstileToken: raw.turnstileToken ?? "",
  };

  // Validate required fields
  if (!data.name || !data.email || !data.message) {
    return c.json({ error: "Missing required fields" }, 400);
  }

  // Only demand a captcha token when the bot gate is configured; otherwise a
  // correctly-behaving client that was served no widget would be rejected.
  if (c.env.TURNSTILE_SECRET_KEY && !data.turnstileToken) {
    return c.json({ error: "Missing required fields" }, 400);
  }

  // Before the email regex too, which backtracks on a long enough value.
  const tooLong = (
    [
      ["name", data.name, LIMITS.name],
      ["email", data.email, LIMITS.email],
      ["subject", data.subject ?? "", LIMITS.subject],
      ["message", data.message, LIMITS.message],
      ["captcha token", data.turnstileToken, MAX_TOKEN_LENGTH],
    ] as const
  ).find(([, value, limit]) => value.length > limit);

  if (tooLong) {
    return c.json({ error: `The ${tooLong[0]} field is too long (max ${tooLong[2]})` }, 400);
  }

  if (!isValidEmail(data.email)) {
    return c.json({ error: "Invalid email address" }, 400);
  }

  return data;
});

const factory = createFactory<Env>();

// Contact form submission, registered at both paths below.
const contact = factory.createHandlers(rateLimited, bodyCap, contactForm, async (c) => {
  // Without these the Worker cannot send anything. 503 rather than a 500 from
  // deep inside Resend: this is a deployment that was never configured, not a
  // request that went wrong.
  if (!c.env.RESEND_API_KEY || !c.env.TO_EMAIL || !c.env.FROM_EMAIL) {
    return c.json({ error: "Contact form is not configured on this deployment." }, 503);
  }

  const data = c.req.valid("json");

  // Verify Turnstile token, when the bot gate is configured at all.
  if (c.env.TURNSTILE_SECRET_KEY) {
    const clientIP = c.req.header("CF-Connecting-IP") || null;
    const outcome = await verifyTurnstile(
      data.turnstileToken,
      c.env.TURNSTILE_SECRET_KEY,
      clientIP,
      new URL(c.env.ALLOWED_ORIGIN).hostname,
    );

    if (outcome === "expired") {
      return c.json({ error: "The captcha expired. Please complete it again." }, 400);
    }
    if (outcome === "rejected") {
      return c.json({ error: "Captcha verification failed. Please try again." }, 400);
    }
  }

  const name = oneLine(data.name);
  const subject = data.subject ? oneLine(data.subject) : null;

  // Build email content
  const htmlContent = await buildHtmlContent(name, data.email, subject, data.message);
  const textContent = buildTextContent(data.name, data.email, data.subject, data.message);

  // Send email via Resend
  const resend = new Resend(c.env.RESEND_API_KEY);

  const emailSubject = subject ? `Contact: ${subject}` : `Contact from ${name}`;

  const email = {
    from: `Serge Gatezh Blog <${c.env.FROM_EMAIL}>`,
    to: c.env.TO_EMAIL,
    replyTo: data.email,
    subject: emailSubject,
    html: String(htmlContent),
    text: textContent,
  };

  // A hash of exactly what is sent: a resend after a lost reply replays the
  // first answer instead of delivering twice (Resend keeps a key 24 h), and a
  // corrected resend gets a new key rather than a 409 for a changed payload.
  const idempotencyKey = `contact/${await sha256Hex(JSON.stringify(email))}`;

  const { data: emailData, error } = await resend.emails.send(email, { idempotencyKey });

  if (error) {
    console.error("Resend error:", error);
    return c.json({ error: "Failed to send message. Please try again later." }, 502);
  }

  return c.json({
    success: true,
    message: "Thank you! Your message has been sent successfully.",
    id: emailData?.id,
  });
});

// The site posts to /api/contact, which its Worker forwards here unchanged
// through a service binding (services/www/worker/index.ts). POST / stays for
// pages loaded before that release, until api.gatezh.com is detached.
app.post("/api/contact", ...contact);
app.post("/", ...contact);

// Errors nothing above handled: the validator's 400 for malformed JSON, the
// 502 for an unreachable siteverify, or an unexpected throw. Every error body
// is JSON, so the form can show it. A 5xx never shows its own message, which
// may be internal; one that attached a response chose what the client reads.
app.onError((err, c) => {
  const status = err instanceof HTTPException ? err.status : 500;
  if (status >= 500) console.error("Worker error:", err);
  if (err instanceof HTTPException && err.res) return err.getResponse();
  const error = status < 500 ? err.message : "An unexpected error occurred. Please try again.";
  return c.json({ error }, status);
});

// Googlebot crawls this host and issues GET, not POST. Answering 405 put the
// API origin in Search Console's "Blocked due to other 4xx issue" bucket, so a
// bare GET returns a 200 that explicitly asks not to be indexed instead.
// Worker-Version lets the deploy prove its version override reached the
// version staged at 0%, rather than silently the live one.
app.get("/", (c) => {
  const version = c.env.CF_VERSION_METADATA?.id;
  return c.json({ service: "gatezh.com contact API", endpoint: "POST /" }, 200, {
    "X-Robots-Tag": "noindex",
    ...(version ? { "Worker-Version": version } : {}),
  });
});

export default app;
