# The e2e suite owns its ports — review (PR #176)

Reviewed: `test/own-port-no-reuse`, rebuilt on `master` after #207 and #211 (one
`chromium` project, `tests/e2e/`, a third `wrangler dev` for the api), against the PR
description and gatezh/blog#168. Installed: `@playwright/test` 1.66.1, Hugo 0.164.0,
wrangler 4.176.0.

## Review Round 1

### Summary

Sound and small. The three web servers now bind env-overridable ports (Hugo 1414 by
default, never the dev stack's 1313 or 8787) and none sets `reuseExistingServer`, so
Playwright's default refuses a port that is already taken. No Important or Minor
findings.

### Important

None.

### Minor

None.

### Nits

- `Number(process.env.TEST_HUGO_PORT ?? 1414)` turns an empty variable into port 0. Only
  someone exporting `TEST_HUGO_PORT=` hits it, and Playwright then fails at once; not
  worth a guard.

### Native-first audit

| Custom piece                          | Built-in checked (where)                                                                                                                                          | Verdict                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `reuseExistingServer` lines (removed) | `TestConfigWebServer.reuseExistingServer`, unset is falsy: "If `false`, it will throw if an existing process is listening" (`playwright/types/test.d.ts`, 1.66.1) | **Use the default**: the PR drops the option rather than setting `false` by hand |
| `TEST_*_PORT` env overrides           | Playwright has no per-run port allocation for `webServer`; `port`/`url` are fixed per config                                                                      | **Keep**: three lines, and the only way to run two suites side by side           |

### Checked and correct

- No spec hardcodes 1313; every navigation goes through `baseURL` (grep of
  `services/www`). `hugo server --port` rewrites the site's `baseURL`, so canonical and
  sitemap URLs follow the port.
- The registry path is keyed on `ASSETS_PORT`, so two suites on different ports keep
  separate registries.
- Resolves review 2026-12-21-feat-forms-through-service-binding #7: a reused local api
  skipped the registry reset; it can no longer be reused.
- CI behaviour is unchanged: it never reused a server.
- `playwright test --list` loads the config: 216 tests in the `chromium` and `assets`
  projects.
- Security: test-only config, binds `127.0.0.1` as before.
