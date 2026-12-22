# go-live verify retry budget — review (PR #212)

Branch `ci/go-live-verify-retry-budget` against `master`, reviewed against the PR
description and its source, gatezh/uxcringe.com#81 (merge `c2427a76`), which fixed
uxcringe staging run 51019078293 ("WWW is not serving the expected commit" right after
wait passed). Checked against bash 5 (ubuntu-24.04 runner), curl 8.x (`--retry`,
`--retry-all-errors`, `-f`), GitHub Actions composite actions, and Bun 1.5.0 (`bun:test`).
No dependency changes.

## Review Round 1

### Summary

Sound port. Verify moves from two inline workflow steps into `go-live.sh verify`,
first proves www serves the build wait matched, then retries every check that reads
the staged versions on one shared budget of 12 retries 5 s apart, exactly the uxcringe
pattern; the zone's settings are read once. The staging and production check sets are
unchanged apart from the new build check. One stale doc pointer to fix; no Important.

### Important

None.

### Minor

#### 1. `docs/markdown-for-agents.md` still points the verify step at `release.yml`

`docs/markdown-for-agents.md:101`
It says "The verify step in `go-live` (`.github/workflows/release.yml`)". The checks
lived in `deploy-workers.yml` before this PR and now live in
`.github/actions/go-live/go-live.sh` (`verify`). Pre-existing, but this PR moves the
checks, so it is the place to correct it: point at `go-live.sh`'s `verify` command.

### Nits

- `go-live.sh` `check_404`: the dropped workflow comment also said `/404` itself answers
  200 and carries robots noindex (`tests/seo.spec.ts`). Worth one clause so no one
  "fixes" the check to hit `/404`.

### Native-first audit

| Custom piece                              | Built-in checked (where)                                                                                                          | Verdict                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `retried` loop with shared budget         | curl `--retry`/`--retry-all-errors` (curl man page: retries transient errors and, with `--retry-all-errors`, any failed transfer) | **Keep**: a stale 200 from the live version is not a transfer error; only a content check can tell. curl's retry is still used per request for blips         |
| Retry at the job level                    | GitHub Actions has no per-step retry for composite or `run` steps (workflow syntax docs)                                          | **Keep**                                                                                                                                                     |
| `build_of` extractor                      | shared with `wait_for`, which already used the same pipeline                                                                      | **Keep**: deduplicates, does not add                                                                                                                         |
| Moving checks from YAML into `go-live.sh` | —                                                                                                                                 | **Keep**: needed to stub-test them; matches the project rule "change the shared deploy steps there, not in the workflows" (`.claude/rules/deployment.md:91`) |

### Checked and correct

- Budget semantics: `retries` is `cmd_verify`'s local and `retried` decrements it by
  bash dynamic scoping; checks run in `$(…)` subshells, so they cannot change outer
  state. Two failing checks exhaust 12 retries then both report (test pins 12 sleeps
  and both `::error::` lines).
- `set -e` interplay: checks run in a `while !` condition, so errexit is off there;
  every check returns explicitly. `[ … ] && staging=true` is exempt from errexit.
- Each check reports every miss of its own before failing (`rc` pattern), and a failed
  read is a miss, not an immediate exit, so one dropped read cannot skip later checks.
- Workflow wiring: `HEADERS` reaches the composite step through the step's `env:`
  (same mechanism stage already uses for `CLOUDFLARE_API_TOKEN`); `GITHUB_RUN_ID` is a
  default runner variable. The go-live job env test still passes unchanged.
- Security: the headers file (Access secret, override) is only ever passed as
  `-H @file`, never printed; miss lines print URLs and status codes only.
- Production-only checks (taxonomies, sitemap, robots.txt, AI crawlers, HTTPS, HSTS)
  and staging's narrower set are preserved; `http://${WWW_URL#https://}/` equals the
  previous hard-coded `http://gatezh.com/` for production.
- `bun run check` (incl. actionlint and shellcheck) and `bun run test` pass.

## Round 1 resolution

| #   | Done                                                                                                    | Verified                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | `docs/markdown-for-agents.md` now points at go-live's `verify` in `.github/actions/go-live/go-live.sh`. | Read the file; no other doc names `release.yml` as the verify step (`git grep "verify step"`). |
| Nit | `check_404` notes that `/404` answers 200 with robots noindex.                                          | `bun run check` (shellcheck)                                                                   |

## Review Round 2

The round 1 fixes (commit `docs(deploy): point the agent-text invariants at go-live's verify`): a doc pointer and a comment. No code paths changed.

| Finding                                                  | Status                                                                     |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1. Stale verify pointer in `docs/markdown-for-agents.md` | Resolved: names `.github/actions/go-live/go-live.sh`, which holds `verify` |
| Nit: `/404` note                                         | Resolved, with the path nit below                                          |

### Summary

Both fixes are correct in substance; neither touches behaviour, so steps 2 to 6 have nothing new to audit. One nit in the restored comment. No Important, no Minor.

### Important

None.

### Minor

None.

### Nits

- `go-live.sh` `check_404` comment cites `tests/seo.spec.ts`; the file is `services/www/tests/e2e/seo.spec.ts` (its "404 page is noindex" test, line 59). The old workflow comment had the same short path.

### Checked and correct

- The other "verify step" mentions (`docs/CSP.md`, `docs/seo.md`, `.claude/rules/seo.md`) name no file and stay true.
- `seo.spec.ts` does pin the 404 page as noindex, so the restored claim is accurate.

## Round 2 resolution

| #   | Done                                                                | Verified                                       |
| --- | ------------------------------------------------------------------- | ---------------------------------------------- |
| Nit | `check_404` comment now cites `services/www/tests/e2e/seo.spec.ts`. | `git ls-files "*seo.spec.ts"`; `bun run check` |
