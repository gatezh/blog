---
description: Contact form configuration and API Worker secrets
globs: services/api/**
---

# Contact Form Configuration

All contact-form configuration lives in the `staging` / `production` GitHub
Environments — never in `hugo.yaml`, `wrangler.jsonc` or `wrangler secret put`.
Full tables in `docs/deployment.md`.

- **Route:** the form posts same-origin to `/api/contact`; the site Worker
  (`services/www/worker/index.ts`, run only for that path) forwards it to the
  api through its `API` service binding. `POST /` on `api.gatezh.com` stays for
  pages loaded before that release.
- **Variables:** `HUGO_PARAMS_TURNSTILESITEKEY`, `ALLOWED_ORIGIN` (required:
  CORS and Turnstile's expected hostname), `HUGO_PARAMS_APIURL` (the release's
  api checks).
- **Secrets:** `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, `TO_EMAIL`,
  `FROM_EMAIL`.
- **This repo is public and so are its Actions logs.** Variable values are
  printed there; secret values are masked. Email addresses and anything else
  not meant to be public are secrets, never variables.
- Turnstile: set the site key and secret together, or neither. One widget per
  environment (they are hostname-bound).
- Local dev reads the repo-root `.env.local` (see `.env.example`).
- The one exception is the rate limit (5 `POST`s a minute per client IP,
  then 429): it is a `ratelimits` binding, which only `wrangler.jsonc` can
  declare. It is not inherited, so every env repeats it with its own
  `namespace_id`.

# API tests

- `bun run test:api` runs both lanes: `bun test` (`tests/*.test.ts`, Bun
  runtime, stubbed bindings) and `test:workers` (`tests/workers/`, Vitest in
  workerd with wrangler.jsonc's bindings). `bun test` ignores
  `tests/workers/**`, which imports `cloudflare:*` modules it cannot resolve.
- The workerd lane shares one runtime across files: prefix keys (rate-limit
  IPs and the like) with the file name, stub bindings on a copy of `env`
  (`{ ...env, BINDING: stub }`), never on `env`, and check order with
  `bun run test:workers --sequence.shuffle`.
