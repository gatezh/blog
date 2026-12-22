# Turnstile secret preflight and nav aria-current — review (PR #204)

PR #204, branch `chore/recipes-2026-12-22` against `master` (`cc29563`), reviewed against the
recipes it applies (convoy `deploy-turnstile-secret-preflight` v2, `hugo-nav-aria-current` v1)
and the PR description. Checked against Hugo 0.164.0, Playwright 1.66.1, jq 1.7.1 and curl 8.5
on `ubuntu-slim` (runner-images readme), and Cloudflare's siteverify docs.

## Review Round 1

### Summary

Both changes are small and sound: the probe keeps the secret off every command line, runs
before CI and any upload, and its table test covers each answer; the nav change keeps every
href and adds only attributes. One Minor: on a redeploy (a rollback) a siteverify outage now
blocks the rollback, against the workflow's own rule that a rollback only warns on an
external dependency.

### Important

None.

### Minor

#### 1. A siteverify outage blocks a rollback

`.github/workflows/release.yml:77-84`

The release preflight runs for `redeploy` too, and the probe fails on "Turnstile unreachable"
or an unexpected answer. The same job's PostHog check documents the policy: "A redeploy (a
rollback) only warns", and the `ci` job skips a redeploy so a rollback mid-incident never waits
on something outside the tag. A transient Cloudflare outage would now stop the rollback.
Fix: `continue-on-error: ${{ inputs.action == 'redeploy' }}` on the step (GitHub's native
switch; the error annotation still shows in the run), with a one-line comment. A release
(`create`) and staging keep failing.

### Nits

- `services/www/tests/blog.spec.ts`: the three `for … of await current(...).all()` loops could
  each be one assertion, `nav a[aria-current="page"]:not([href="/posts/"])` with
  `toHaveCount(0)`, which reads as the invariant itself.

### Native-first audit

| Custom piece                       | Built-in checked (where)                                                                                                                            | Verdict                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `probe.sh` siteverify probe        | Turnstile widget API (returns the widget's secret, needs a Turnstile read permission on the deploy token); `check-deploy-config` sees booleans only | **Keep**: no built-in validates a secret without widening the deploy token            |
| Template `aria-current` conditions | Hugo `IsMenuCurrent` / `HasMenuCurrent` (gohugo.io/methods/page/ismenucurrent)                                                                      | **Uses the built-in**; `pageRef` is what makes them match                             |
| Footer `.Eq $` for "All talks"     | Hugo `Page.Eq`                                                                                                                                      | **Uses the built-in** (a link generated from the column's own page, not a menu child) |

### Checked and correct

- Secret handling: the value enters only through the step's `env:`, `jq env[$name]` builds the
  body, `curl -d @-` reads stdin; no `--arg`/`-d` expands it (recipe Verify step 3 grep: no match).
- Test keys: `^[123]x0{31}AA$` matches the published 35-character secrets; the probe never
  prints the value; the table test covers all three.
- Placement: both preflight jobs carry the environment, so `secrets.TURNSTILE_SECRET_KEY`
  resolves; `ubuntu-slim` ships jq and curl; `$/` loads the action without a checkout.
- Hugo: all five `pageRef`s resolve (hrefs in the build are unchanged); the recipe's whole-build
  check reports 28 pages, 0 failing; pager pages and fragment links (`/talks/#…`) carry no
  wrong state.
- Accessibility: never `aria-current="false"`; the visual class and `aria-current="page"` share
  one condition.

## Round 1 resolution

| #   | Done                                                                                                                               | Verified                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | `continue-on-error: ${{ inputs.action == 'redeploy' }}` on the release probe step, with a comment; staging and `create` still fail | `lint:actions` (actionlint) passes |
| Nit | The loops became `:not([href=…])` count-zero assertions                                                                            | The test passes in `desktop-light` |

## Review Round 2

The fixes since round 1 (`release.yml` probe step, the aria-current test).

| Round 1 finding                          | Status                                                                                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. A siteverify outage blocks a rollback | Resolved: step-level `continue-on-error` takes an expression and applies to a `uses:` step; the failure annotation stays in the run, and `create` and staging still fail |
| Nit: loop assertions                     | Resolved: `:not([href=…])` is a valid attribute negation, and the count-zero form states the invariant                                                                   |

### Important

None.

### Minor

None.

### Nits

None.
