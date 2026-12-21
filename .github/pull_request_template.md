<!--
Title: a Conventional Commit summary, e.g. "fix(api): time out siteverify after 10 s".
Sections: What / Why / Changes, plus optional Notes.
Keep it concise: summarize intent and impact, don't restate the diff.
Delete any section that doesn't apply, and remove these comments before submitting.
-->

## What

<!-- One sentence: what does this PR do? -->

## Why

<!-- Brief context on why this change is needed. Link the issue, spec or plan if there is one. -->

## Changes

<!-- Bullet points of specific changes. Group related changes; call out files deleted or renamed. -->

-

## Notes

<!--
Optional. Call out: changes to services/*/wrangler.jsonc environments or bindings (the
contact rate limit is declared there), new GitHub environment variables or secrets (deploys
run only in GitHub Actions; a push to master deploys staging, a release deploys production),
the generated _headers/_redirects (services/www/layouts), Hugo config
(services/www/hugo.yaml), new dependencies, breaking changes and known follow-ups.
Delete this section if there's nothing to add.
-->

## Verification

<!-- The same gate CI runs (.github/workflows/ci.yml). Tick only what you actually ran. -->

- [ ] `bun run check` (lint + actionlint + format + typecheck + build + dedupe + hook, preflight and client-config tests) passes
- [ ] `bun run test` (go-live action and API tests) passes
- [ ] `bun run test:e2e` (Playwright) passes
- [ ] Verified the change in the running site (`bun run dev`) where applicable
