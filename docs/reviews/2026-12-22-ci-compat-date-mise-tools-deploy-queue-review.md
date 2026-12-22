# Compatibility date, per-job mise tools, deploy queue: review (PR #210)

Branch `ci/compat-date-mise-tools-deploy-queue` against `master`, reviewed against the PR
description and three convoy recipes: `wrangler-compat-date-tracks-workerd`,
`ci-per-job-mise-tools` and `deploy-concurrency-queue`. No plan document.

Checked against: wrangler 4.176.0 with workerd 1.20261216.1 (bun.lock),
`@cloudflare/unenv-preset` 2.16.2, `@cloudflare/vitest-plugin` (same workerd),
`jdx/mise-action` v5.2.3 (`82a612c5`, its `action.yml`), actionlint 1.7.12 and
shellcheck 0.11.0 (`.mise.toml`), workerd's `compatibility-date.capnp` at tag
v1.20261216.1 and the Cloudflare compatibility-flags docs (cloudflare-docs,
`src/content/compatibility-flags/`).

## Review Round 1

### Summary

The change is small and uses the built-ins it should: mise-action's own `install_args`
for the tool sets, and the locked workerd's date for the runtime. CI is green with the new
date (Workers pool, e2e against `wrangler dev`, both Workers' `versions upload --dry-run`
per env), and the tool sets match what each job runs. One Minor: the project
instructions still say every CI job installs Hugo and Bun, and do not say a job names its
tools.

### Important

None.

### Minor

#### 1. The project instructions do not say each job names its tools

`.claude/CLAUDE.md:21-23`

"Hugo and Bun versions are read from `.mise.toml` by every CI and deploy job, via
`jdx/mise-action` in `.github/actions/setup`" was true when the action installed
everything. Now upload, go-live, rollback and the upstream sync install Bun alone, and a
step added to one of them that runs Hugo (or a new pinned tool used outside the lint job)
fails with "command not found" in CI only. The `.mise.toml` comment says which job installs
what, but CLAUDE.md is where a contributor looks first. Fix: say that each job installs
the tools its `tools:` input names (default Bun and Hugo, `all` in CI's lint job), so a
new tool or step goes there too.

### Nits

- `deploy-workers.yml` go-live: the comment "go-live runs wrangler (bunx) and curl" leaves
  out jq, which go-live.sh also calls. All three besides Bun come with the runner image;
  saying "everything else it calls ships with the runner" is both shorter and complete.

### Native-first audit

| Custom piece                                     | Built-in checked (where)                                                                                                                                                  | Verdict                                                                                                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools` input on the setup action                | mise-action `install_args` (`action.yml` at the pinned SHA: "such as \"bun\" to only install bun", `--locked` added automatically, cache key has `{{install_args_hash}}`) | **Keep**: it is the built-in, passed through; the input only gives `all` a name                                                                                         |
| `tools` input vs a job-level `MISE_ENABLE_TOOLS` | mise-action README / cache key options                                                                                                                                    | **Keep** `install_args`: the default cache key omits `MISE_ENABLE_TOOLS`, so each job would need its own `cache_key_prefix`; no job here runs `mise run` or `mise exec` |
| `compatibility_date` rule comment                | wrangler `--latest` / `DEFAULT_COMPAT_DATE`                                                                                                                               | **Keep**: wrangler has no "follow my workerd" setting in the config; the comment is the only tie                                                                        |
| Dropped `nodejs_compat` flag                     | workerd default from 2026-08-04 (`compatibility-date.capnp`)                                                                                                              | **Replace** (done in this PR): the default covers it                                                                                                                    |

### Checked and correct

- **The date.** One workerd in bun.lock (1.20261216.1, the Vitest pool resolves the same),
  so 2026-12-16 is the right target; `wrangler types` regenerates from it in `typecheck`.
  The www and api configs carry the rule; there is no Dependabot `bun` entry to annotate.
- **Flags turned on by the jump** (2026-07-29 to 2026-12-16), each against `src/`, the
  www Worker and the api's built bundle: `nodejs_compat`/`_v2`, `spec_compliant_dispatch_exceptions`,
  `durable_object_io_tasks_prevent_eviction`, `workflows_enable_fast_engine_creation`,
  `new_module_registry`, `enable_request_signal`, `pipe_to_backward_propagation`,
  `cache_option_preserves_cache_control`, `nodejs_process_version_24`,
  `wasm_source_url_support`, `temporal`, `udp_ingress`. None changes behaviour here
  (table in the PR body). www gaining Node.js compatibility adds nothing to its bundle:
  CI's dry run still reports 0.18 KiB, and unenv-preset 2.16.2 injects no `console` or
  `process` polyfill at this date (`dist/index.mjs:326-340`, `:480`).
- **Tool sets per job**, traced through `package.json` scripts: lint `all` (`check` runs
  gotmplfmt, actionlint, shellcheck); test-browser and the deploy build the default Bun and
  Hugo (Playwright's `hugo server`, `bun run --cwd services/www build`); upload, go-live,
  rollback Bun (bunx wrangler, curl, jq); upstream sync Bun (its script runs only `gh`);
  `audit.yml` already `bun`. CI log: test-browser ran `mise install --locked bun
  hugo-extended`, lint `mise install --locked`.
- **Deploy concurrency.** Staging: per-ref group, default queue, gated by the
  `master`-only environment policy (read with `gh api`). Release: `deploy-production`,
  `cancel-in-progress: false`, `queue: max`. Rollback and the go-live job share a
  `queue: max` go-live group, so a rollback waits for one go-live, never for CI: deliberate
  and commented in both files, and nothing outside go-live changes what is live. No
  `cancel-in-progress: true` outside `ci.yml`, whose group is per PR or per caller run.
- **Security.** The deploy jobs holding the Cloudflare token now download two fewer
  third-party binaries and build nothing from Go source. No secret or token moved.

## Round 1 resolution

| #   | Done                                                                                                                                                                                                                               | Verified                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1   | `.claude/CLAUDE.md` "Tool Version Sync": each job installs what its `tools:` input names (default Bun and Hugo, `all` in CI's lint job, `bun` where nothing else is needed), and a step needing another pinned tool adds it there. | Read against the `tools:` values in the workflows. |
| Nit | The go-live comment now says everything besides wrangler ships with the runner.                                                                                                                                                    | `bun run lint:actions`                             |

## Review Round 2

Covers the fix commit only (`.claude/CLAUDE.md`, the go-live comment).

| Round 1 finding                    | Status                                                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Instructions omit per-job tools | **Resolved.** The text matches every `tools:` value (lint `all`; test-browser, build default; upload, go-live, rollback, upstream `bun`). |
| Nit: go-live comment omits jq      | **Resolved.** jq, curl and timeout are runner-image tools; the comment no longer lists them one by one.                                   |

### Summary

Both fixes are accurate and add no new behaviour. No Important, Minor or Nit findings.

### Important

None.

### Minor

None.

### Checked and correct

- `audit.yml` calls mise-action directly with `install_args: bun`, not through the setup
  action; the CLAUDE.md line describes the setup action's jobs, and `.mise.toml`'s comment
  names audit.yml, so nothing is left undocumented.
- `bun run check` passes on the fix commit (format, actionlint and the rest).
