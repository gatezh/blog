# Retire the api's public host: review (PR #203)

Branch `chore/retire-api-host` against `master` (3 commits): the convoy recipe
`retire-public-api-host` v1 applied to blog. The api Worker drops `POST /`, `cors()`,
`ALLOWED_ORIGIN` and the `CONFIG_ERROR` gate, takes Turnstile's expected hostname from the request,
and moves its health from `GET /` to `GET /api/health`; www forwards that path; the api's
`wrangler.jsonc` loses its routes; go-live, both deploy workflows, the config check and the docs
follow. Detaching the custom domains is a separate step (recipe Apply step 8), not in the PR.
Checked against hono 5.0.3 and wrangler 4.176.0 as installed (`bun.lock`), and the Cloudflare docs
on version overrides and service bindings.

## Review Round 1

### Summary

The change does what the recipe asks, and Detect checks a-f all hold: no routes, `workers_dev`
and `preview_urls` false at the top level only, no `cors` or `Access-Control-*`, Turnstile reads
`new URL(c.req.url).hostname`, health sits at a `run_worker_first` path that every deploy check
reads with both override entries, and no workflow, action, current doc or env template names the
old hosts or variables. No Important issues. Three Minor ones: the new health assertion in both
verify steps repeats what the wait already proved and can flake on the first rollout; no test pins
the expected hostname to the request's host; and the redeploy note in `docs/deployment.md` gives
the wrong reason an older tag fails.

### Minor

#### 1. The verify steps' health check repeats the wait, and can flake on the first rollout

`.github/workflows/deploy-staging.yml:375-378`, `.github/workflows/release.yml:464-467`

`go-live`'s wait already requests `${WWW_URL}/api/health` with `curl -sf` and the override header,
and passes only when the response is a 2xx whose `Worker-Version` equals `API_VERSION_ID`
(`.github/actions/go-live/go-live.sh:122-123`). The new `grep -q '"status":"ok"'` check adds
nothing to that. It can also fail. The form check a few lines above retries 12 times because "the
override does not spread evenly, so a request right after the wait can still land on the live site".
On the first deploy of this change in each environment, the live www has no `/api/health` in
`run_worker_first`, so a request that lands on it gets the site's 404 page. `fetch` retries only 3
times with a 2 s delay, so the step can fail after a good deploy. On every later deploy the live
pair also answers `"status":"ok"`, so the check cannot tell the staged api from the live one.

Fix: delete the four lines in both workflows. If a trace in the log is wanted, keep a comment only:

```bash
          # The api's health, through www's binding, is checked by the wait
          # above (its Worker-Version must name the staged version).
```

#### 2. No test shows that Turnstile's expected hostname follows the request's host

`services/api/tests/contact.test.ts:310-356`

Every Turnstile test posts to `https://gatezh.com/api/contact` and stubs siteverify with
`hostname: "gatezh.com"`, the same value the removed `ALLOWED_ORIGIN` held. A regression to a
hardcoded `"gatezh.com"` would pass every test, and staging (`staging-www.gatezh.com`) would then
reject every real token. Add to the `turnstile` block:

```ts
test("the expected hostname is the request's own host", async () => {
  turnstileResponse = { success: true, hostname: "staging-www.gatezh.com" };
  const staging = "https://staging-www.gatezh.com/api/contact";
  expect((await app.request(staging, request(VALID), ENV)).status).toBe(200);
  // The same token presented on production is refused.
  expect((await submit(VALID)).status).toBe(400);
});
```

#### 3. The redeploy note gives the wrong reason an older tag fails

`docs/deployment.md:201-203`

The note says an older tag fails the wait because "its api answers health only at the retired
host". The go-live action and the verify steps come from the workflow's own commit, `master`
(`uses: $/.github/actions/go-live`; `go-live.sh:2-5`), and the wait reads
`${WWW_URL}/api/health`. A tag from before this change fails for two other reasons: its www does not
list `/api/health` in `run_worker_first`, so the request gets the site's 404 page, and its api has
no `/api/health` route anyway (it answered `GET /`). There is a third gap the note should state: the
upload no longer passes `--var ALLOWED_ORIGIN`, which that older api needs, so it would answer every
request with `503 CONFIG_ERROR`. The conclusion (it fails before the promote, so use the instant
rollback) is right. Replace the three lines with:

```markdown
A tag from before the api lost its hostname fails `go-live`'s wait, before
anything is promoted: its www does not forward `/api/health`, and this
workflow no longer passes the `ALLOWED_ORIGIN` its api requires. Roll back to
one of those instantly, below.
```

### Nits

- `services/api/src/index.ts:248-253`: the comment breaks after "Other sites" in the middle of a
  sentence. Reflow it to the 100-column width of the comments around it.
- `services/api/wrangler.jsonc:32` and `docs/deployment.md:92-93`: an edited line runs well past
  the wrap width of its neighbours (oxfmt does not wrap comments or Markdown prose). Rewrap by hand.
- `.github/actions/go-live/go-live.sh:100-103`: "so the hostnames the checks use exist" now applies
  to www only. For the api, `triggers deploy` logs "No targets deployed" and keeps workers.dev off.
  Suggested wording: "so www's hostname exists and the api's workers.dev stays off".
- `.claude/rules/deployment.md`: the blank lines added after four headings and one list intro are
  formatter churn, unrelated to this change. They are harmless, so keep them or drop them.

### Native-first audit

| Custom piece                               | Built-in checked (where)                                                                                                                                                               | Verdict                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `cors()` and its `ALLOWED_ORIGIN` callback | Same-origin through the service binding: the browser preflights a cross-site JSON POST, and `methodNotAllowed` answers it 405 with no `Access-Control-*` (new test, `contact.test.ts`) | **Removed**: nothing cross-origin remains                                                                      |
| `CONFIG_ERROR` required-vars gate          | None needed: no variable is required now, and every secret degrades one feature                                                                                                        | **Removed**                                                                                                    |
| Turnstile hostname comparison              | Siteverify takes no expected-hostname parameter; Cloudflare's server-side validation docs compare the response's `hostname` in code ("Validate the action and hostname")               | **Keep**, now from `c.req.url`, which the binding forwards unchanged                                           |
| `GET /api/health` with `Worker-Version`    | `version_metadata` binding (used); hono has no health helper                                                                                                                           | **Keep**: Cloudflare's version-overrides page recommends returning the version id to prove an override applied |
| www forwarding `/api/health`               | `assets.run_worker_first` path list (Workers static assets docs)                                                                                                                       | **Keep**: exact path, not `/api/*` or `true`                                                                   |
| Override header carried to the api         | Version overrides docs, "Service bindings": forwarding the original request carries the header automatically; `worker/index.ts` passes `request` as is                                 | **Correct**, no code needed                                                                                    |
| Health assertion in the verify steps       | The wait in `go-live.sh` (same URL, `-f`, exact version)                                                                                                                               | **Remove** (#1)                                                                                                |

### Checked and correct

- Detect a: `services/api/wrangler.jsonc` has no `routes` or `route` anywhere; `workers_dev` and
  `preview_urls` are `false` at the top level, and neither env sets them. Each env keeps its `name`,
  which www's bindings target.
- Detect b: no `cors` import or `Access-Control-*` header in `services/api`; the only routes are
  `POST /api/contact` and `GET /api/health`; `POST /` is a 404 (new test).
- Detect c: Turnstile's expected hostname is `new URL(c.req.url).hostname`. The binding forwards the
  visitor's request, so this is the site's host in every environment. A client cannot choose it:
  Cloudflare routes on that host to reach www at all.
- Detect d: `run_worker_first` is `["/api/contact", "/api/health"]`; `go-live.sh` wait and the
  verify steps send the Access headers and one `Cloudflare-Workers-Version-Overrides` header naming
  both Workers. Cloudflare's docs confirm a forwarded request carries the override to the
  downstream Worker (fetch bindings only, which this is).
- Detect e: no workflow, action or script names `API_URL`, `HUGO_PARAMS_APIURL`, `ALLOWED_ORIGIN`,
  a CORS preflight or an api URL in a summary. `rollback.yml` never did.
- Detect f: `git grep` for the old hosts and variables outside `docs/reviews/` and `docs/plans/`
  finds only ADR-004 and ADR-005 (each now says "Since retired"), `docs/deployment.md`'s record of
  the retirement and rollback notes, and `docs/native-first-audit.md`'s history rows.
- Cross-site protection without `cors()`: a cross-site JSON POST needs a preflight, which gets a 405
  with no `Access-Control-Allow-Origin` (new test); a simple request (`text/plain`, form types) is
  refused by `validator("json")` before Turnstile or Resend (existing test). Rate limit, body cap,
  validator, Turnstile and the 503 for missing Resend config are unchanged on the form path.
- `go-live.test.ts` stub: `"$WWW_URL/api/health"` is matched before the `"$WWW_URL"*` catch-all, so
  the api's version comes from the api's override entry, as in production. The removed
  "no API_URL" case has nothing left to cover. `bun test ./.github`: 42 pass.
- `check.sh` and `check.test.sh`: the `ALLOWED_ORIGIN` and `HUGO_PARAMS_APIURL` checks and their
  cases are gone. The remaining cases still cover a pass, a warning and each failure.
- Release form check: dropping the `services/www/worker/index.ts` guard is safe. A tag from before
  the binding fails the wait first, since its www has no `/api/health`.
- e2e (`services/www/playwright.config.ts`): the api webServer no longer needs `--var`, its readiness
  URL `/api/health` exists, and the binding spec (`tests/assets.spec.ts:171-194`) still expects the
  api's 503 through the site Worker. No spec requests the api's port or `/`.
- `services/api` unit tests (`tests/contact.test.ts`: 56 pass) and the Workers smoke test now use
  the forwarded URLs (`https://gatezh.com/api/...`, `https://site.test/api/...`).
- Cost: `/api/health` is one exact path, read only by the deploy checks (two billed invocations per
  request on the Free plan).
- Left for after the merge, per recipe Apply step 8 and not a finding: detach `staging-api.gatezh.com`
  after the staging deploy and `api.gatezh.com` after the release, check for a leftover Advanced
  Certificate and DNS record, and delete the `ALLOWED_ORIGIN` and `HUGO_PARAMS_APIURL` variables
  from both GitHub environments once the release is live.

## Round 1 resolution

| #   | Done                                                                                                                   | Verified                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | Health check removed from both verify steps; a comment points at the wait, which already matches the api's version.    | `bun run check` (actionlint)              |
| 2   | Test added: a staging-host token passes on the staging URL and is refused on production.                               | `bun test tests/contact.test.ts`: 57 pass |
| 3   | Redeploy note gives the real reasons: the old www does not forward `/api/health`, and no `ALLOWED_ORIGIN` is uploaded. | Read against `go-live.sh` and the upload  |

Nits left as they are.

## Review Round 2

Only the round 1 fix commit.

| #   | Status                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Resolved. `fetch` is still used by the other checks in both steps; the wait stays the one health and version check.    |
| 2   | Resolved. A hardcoded hostname fails the new test: the staging request passes only if the host comes from the request. |
| 3   | Resolved. Both reasons hold: the old www has no `/api/health` in `run_worker_first`, and the upload passes no `--var`. |

No Important or Minor findings.
