# resend 6.45.0 upgrade — review (branch chore/resend-6.45.0, gatezh/blog#214)

Reviewed the branch diff against `github/master`: `resend` 6.18.0 to 6.45.0 in `services/api`, plus `semver` 7.8.5 to 7.8.6 in `bun.lock` from `bun audit fix` (GHSA-rfgr-cjwv-66j6). Checked against installed `resend@6.45.0` (types in `dist/index.d.mts`, `package.json`) and `semver@7.8.6`. Latest 6.x published is 6.50.1; the issue pins 6.45.0, so 6.46 to 6.50 are noted below, not adopted.

## Review Round 1

### Summary

Clean dependency bump. The Worker's single call, `resend.emails.send(email, { idempotencyKey })` at `services/api/src/index.ts:410`, still matches the 6.45.0 types, and the `{ data, error }` result shape is unchanged. No Important or Minor findings.

### Important

None.

### Minor

None.

### Nits

- `docs/native-first-audit.md:8` records "resend 6.18.0" as installed at the 2026-11-04 sweep. It is a dated sweep record, so it is left as history.

### Native-first audit

| Custom piece                                                            | Built-in checked (where)                                               | Verdict                                                                    |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `idempotencyKey` derived from a SHA-256 of the payload (`index.ts:408`) | `idempotencyKey` option on `emails.send` (installed `index.d.mts:452`) | **Keep**: already uses the SDK's built-in option                           |
| Resend SDK itself                                                       | Cloudflare Email Service binding                                       | **Keep**: already ruled "Later" in the ledger, versions do not change that |

### Upgrade opportunities

Release notes 6.18 to 6.50.1 (GitHub releases of resend/resend-node) read for anything touching `emails.send`:

- 6.45 line adds `RESEND_DEBUG`-gated API error logging (opt-in); no behaviour change for the Worker unless set.
- Response headers are returned on all responses and error responses preserve headers; additive.
- Typed error names gained (`resource_in_use`, `suspended_api_key`, fixed `invalid_api_key` typo, `statusCode` in `ErrorResponse`); additive types.
- Aborted error responses are now treated as network failures; consistent with the Worker's existing error branch.
- Runtime requirement `node >=20` in package.json; the Worker runs on workerd, unaffected.
- 6.49 accepts a function as API key (not needed; the key comes from `c.env`).

### Checked and correct

- `bun run typecheck` and `bun run test` (57 bun tests, 3 workers tests) pass; `bun run check` passes in full including the production dry-run build.
- `bun audit` reports no vulnerabilities after the lockfile change; the diff touches only `bun.lock` and `services/api/package.json`, and `bun dedupe --check` is clean.
- Exact pin kept (`6.45.0`), no new dependencies.
