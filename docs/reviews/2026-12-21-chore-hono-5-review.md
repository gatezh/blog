# hono 5.0.3 and defineMiddleware: review (PR #202)

Branch `chore/hono-5` against `master`: hono 4.13.14 to 5.0.3, a test for a thrown non-Error,
and the convoy recipe `hono-define-middleware`. Checked against hono 5.0.3 as installed
(`node_modules/.bun/hono@5.0.3`), the v5.0.0 release notes and migration guide, and the v5.0.4
release notes.

## Review Round 1

### Summary

The upgrade is clean: nothing in the API uses what v5 removed or changed (adapters, CJS,
`c.req.json()` without a validator, signed cookies, wildcard routes), and the recipe is applied
(Detect reports `PRESENT`). No Important or Minor issues.

### Nits

- hono 5.0.4 (2026-12-21) is out. Its fixes are in JSX, the proxy helper, PatternRouter and
  `hono/tiny` types, none of which the API uses, and `minimumReleaseAge` holds it back for a week
  anyway. Leave it to the next dependency round.

### Native-first audit

| Custom piece                              | Built-in checked (where)                                                                                                                                | Verdict                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Rate-limit middleware                     | `defineMiddleware`, `hono/handler` (`dist/helper/handler/define-middleware.d.ts`)                                                                       | **Replaced** `createMiddleware` (deprecated in 5.0.3)                                                             |
| `for` loop registering both contact paths | `defineHandler` and `composeHandlers` (`hono/handler`): both `@experimental` in 5.0.3; `app.on` with a path array loses the validator's types (TS 2769) | **Keep**: inline handlers per path, as the recipe says; `retire-public-api-host` drops `POST /` and the loop next |
| `CF-Connecting-IP` header read            | `getConnInfo` now lives in `@hono/cloudflare-workers` (v5 release notes, section 2), a new dependency                                                   | **Keep**: same one-line read, no dependency added                                                                 |

### Checked and correct

- v5 breaking changes against `services/api/src/index.ts`: no adapter import, no removed API
  (`app.fire`, `app.mount`, `req.routePath`), `c.json()` only gets plain objects (a nested
  `undefined` `id` is dropped by `JSON.stringify`, not thrown), no wildcard routes.
- The thrown non-Error now reaches `onError` (hono PR #5513); the new test pins the app's own 500
  body for it.
- Middleware order is unchanged: rate limit, body cap, validator, handler, on both paths, still
  registered before `onError` and `GET /`, so `methodNotAllowed` builds the same `Allow` lists.
- `bun run --cwd services/api typecheck` (no TS 6385) and `test` (60 unit, 3 Workers tests) pass;
  `oxfmt` fixes the CI `format:check` failure in `contact.test.ts`.
