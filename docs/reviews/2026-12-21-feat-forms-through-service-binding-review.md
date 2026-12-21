# Contact form through a service binding — review (PR #199)

Branch `feat/forms-through-service-binding` against `master`, reviewed against the convoy
recipe `forms-through-service-binding` and the PR description. Installed: wrangler 4.176.0
(miniflare/workerd 1.20261216), hono 4.13.14, @playwright/test 1.66.1, Bun 1.5.0.

## Review Round 1

### Summary

The binding, routing, Hono and deploy-check logic hold up. No Important findings. Three
Minor: a false preflight warning on every staging deploy, repo rules that tell agents to
remove the new Worker, and an e2e spec thinner than the recipe asks for.

### Important

None.

### Minor

#### 1. Every staging deploy warns that `HUGO_PARAMS_APIURL` is not set

`.github/workflows/deploy-staging.yml` preflight no longer passes the variable, so
`check.sh` warns on every run, with text about releases. Fix: pass it again (the variable
still exists on staging and its shape is still worth checking).

#### 2. Repo rules tell agents to undo this change

`.claude/rules/seo.md:37` says "no Worker code in www ... do not add one back";
`.claude/rules/project-structure.md:28` says "(no Worker code)"; ADR-005 is listed as
plain Accepted. Fix: narrow the rule to page-serving Worker code, list `worker/`, amend
ADR-005.

#### 3. No e2e sends the real form through the binding

`tests/assets.spec.ts` posted `{}` with `request.post`; every browser test stubs
`**/api/contact`. Recipe step 8 asks for a real submission: one POST, no OPTIONS, the
api's answer on the page. Fix: submit the form in the `assets` project unstubbed and expect
the api's 503 (no Resend key locally).

### Nits

- 4. Comments still name only `POST /` (`services/api/wrangler.jsonc` rate-limit note,
     `check.sh`'s Resend warning).
- 5. `docs/deployment.md`'s `serve` command ignores `.env.local`'s `WWW_PORT`.
- 6. (Not valid) "www has no observability block": `services/www/wrangler.jsonc` already
     enables logs.
- 7. A reused local api server skips the registry reset (local only).

### Native-first audit

| Custom piece                 | Built-in checked (where)                                                                                                             | Verdict                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Forwarder Worker             | service binding `fetch`, `run_worker_first` (Workers docs)                                                                           | **Keep**: it is the platform pattern |
| Two-path registration        | `createFactory().createHandlers` (hono 4.13.14 `helper/factory`); `app.on(method, paths[])` loses validator types (`types.d.ts:118`) | **Keep**                             |
| Two `wrangler dev` processes | one `-c W -c A` process cannot take `--var` for the api                                                                              | **Keep**                             |

### Checked and correct

`run_worker_first` exact path (404s keep `not_found_handling`, miniflare `has_static_routing`);
per-env binding names; GET `/api/contact` answers the api's 405; deploy-check bash and the
`worker/` guard (go-live checks out the release commit); curl retries never repeat a 400;
version override header carries both Workers; Playwright webServer order and
`WRANGLER_REGISTRY_PATH`; no stale `apiUrl`/`data-api-url`; CSP; security (original request
forwarded, `CF-Connecting-IP` intact, Turnstile hostname from `ALLOWED_ORIGIN`). No zone
rate-limit or WAF rule matches the api host or `/api/contact` (`cf rulesets get`).

## Round 1 resolution

| #   | Done                                                                                          | Verified                                           |
| --- | --------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1   | Staging preflight passes `HUGO_PARAMS_APIURL` again                                           | `bun run check`                                    |
| 2   | `seo.md` narrowed, `worker/` in project-structure, ADR-005 amended, docs index says Amended   | read                                               |
| 3   | The binding spec now submits the real form: expects the api's 503 text and exactly one `POST` | `test:e2e --project=assets`, 59 passed             |
| 4   | Both comments name both paths                                                                 | read                                               |
| 5   | Doc command is `bun --env-file=.env.local run --cwd services/www serve`                       | read                                               |
| 6   | Not done: the finding was wrong                                                               | `services/www/wrangler.jsonc` `observability.logs` |
| 7   | Not done: local only, CI never reuses                                                         | —                                                  |

## Review Round 2

Fix commit `acd9293`. Findings 1, 2, 3 and 5 are resolved and 6 is withdrawn; 7 stays local-only.
Finding 4 is partly done: `check.sh:70` and the `REQUIRED_ENV_VARS` comment still name only `POST /`.

### Important

None.

### Minor

#### 8. The spec's "no preflight" claim could not fail

`tests/assets.spec.ts`: it matched by pathname only, so a form posting cross-origin to another
host's `/api/contact` would still pass. Fix: assert the one request is a `POST` to the page's own
origin. Same-origin is what makes a preflight impossible.

## Round 2 resolution

| #   | Done                                                                                       | Verified                                                 |
| --- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| 4   | `check.sh:70` and the `REQUIRED_ENV_VARS` comment say "the form"                           | read                                                     |
| 8   | The spec records method and full URL, and expects exactly `POST <page origin>/api/contact` | `test:e2e --project=assets -g "reaches the api"`: passed |

## Review Round 3

Fix commit `b073e0e`: 4 and 8 are resolved. The new assertion compares against
`new URL("/api/contact", page.url())`, which is the site's own origin in the `assets` project.
No Important, Minor or Nit findings.
