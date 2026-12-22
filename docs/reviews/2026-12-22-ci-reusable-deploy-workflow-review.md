# Reusable deploy workflow, go-live v2 and deploy audit — review (PR #209)

Branch `ci/reusable-deploy-workflow` against `master` (c4dcbca), PR #209. No plan document:
reviewed against the PR description and the convoy recipes it applies
(`deploy-reusable-workflow` v1, `versioned-deploy-go-live` v2, `deploy-audit-on-reused-tree` v1),
with gatezh/vysotska.com `master` as the reference shape.

Checked against: wrangler 4.176.0 (bun.lock; `triggers deploy --show-diff` and the
`version-upload` output entry's `worker_name` read in `wrangler-dist/cli.js`), actionlint and
shellcheck as pinned in `.mise.toml`, Bun 1.5.0, GitHub Actions docs for reusable workflows and
re-runs (docs.github.com, fetched 2026-12-22).

## Review Round 1

### Summary

The split is faithful: per environment, the same steps run as before, apart from the
differences the PR body lists, and every recipe Detect now reads `PRESENT` / `CURRENT`
(scripted checks of Verify 2 to 7, actionlint with both positive controls, 52 go-live tests).
No Important findings. Two Minor ones: the go-live tests lost their link to the workflow's
go-live env, and two docs still state a job-condition rule the called workflow's root job
deliberately breaks.

### Important

None.

### Minor

#### 1. The go-live tests no longer read the workflow's go-live env, so a dropped or renamed key passes

`.github/actions/go-live/go-live.test.ts:39-50, 180-200`

Before, `harness()` spread `jobs["go-live"].env` from each workflow, so a key missing from a
workflow (say `EXPECT_BUILD`) made the tests fail. Now the harness builds the whole env itself
from `callerInputs()`, and nothing reads `deploy-workers.yml`'s `go-live.env`. Deleting
`WWW_URL:` from that job would pass every test and fail only in the first deploy. Fix: read the
key set of `deploy-workers.yml`'s `jobs.go-live.env` and assert it contains every variable the
harness supplies from the workflow side (`WRANGLER_ENV`, `API_WORKER`, `WWW_WORKER`,
`API_VERSION_ID`, `WWW_VERSION_ID`, `WWW_URL`, `EXPECT_BUILD`, `DEPLOY_LABEL`,
`DEPLOY_MESSAGE`, `CLOUDFLARE_ZERO_CLIENT_ID`, `CLOUDFLARE_ZERO_CLIENT_SECRET`).

#### 2. Two docs still say every deploy job conditions on its direct `needs`

`.claude/rules/deployment.md:71-74`, `docs/deployment.md:211-213`

Both state that each job below a skippable one uses
`if: ${{ !cancelled() && needs.<job>.result == 'success' }}`. `deploy / build` has no `needs`
and uses `if: ${{ !failure() && !cancelled() }}` on purpose: a skipped `ci` in the caller would
otherwise skip it (the recipe's observed behaviour, stated in the workflow's comment). The rule
file steers future edits, so someone "fixing" `build` to match it would get an invalid `needs`.
Fix: add that a called workflow's root job, having no `needs`, uses
`!failure() && !cancelled()` and leaves the decision to the caller's `deploy` job.

### Nits

- The two upload steps repeat the same eight lines that read and validate the version id and
  Worker name. An action for two call sites would be more indirection than it saves; keep.
- The staging and production verify steps share the `fetch`/`status` helpers and the form
  retry loop. That duplication existed across the two files before and is moved, not added.

### Native-first audit

| Custom piece                                         | Built-in checked (where)                                                                                  | Verdict                                                                                                     |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `deploy-workers.yml`                                 | GitHub reusable workflow (`workflow_call`), which it is                                                   | **Keep**                                                                                                    |
| Secrets passed by name, each `required`              | `secrets: inherit` (GitHub reuse docs)                                                                    | **Keep**: `inherit` hides which secrets the deploy reads and makes a missing one arrive empty with no error |
| `bounded` (`timeout 15`) and `retry` in `go-live.sh` | wrangler request timeout (none in 4.176.0's CLI options); step `timeout-minutes` (per step, not per call) | **Keep**: nothing bounds one wrangler call                                                                  |
| Exact-pair state machine in `unstage_one`            | `wrangler rollback` (rolls back the whole deployment, no pair check)                                      | **Keep**: must not undo a later deploy or rollback                                                          |
| Worker names from wrangler's output file             | hand-typed names                                                                                          | **Replaced** in this PR (wrangler's own `worker_name`)                                                      |
| `promote_one` confirm read                           | `versions deploy` exit status only                                                                        | **Keep**: a 0% leftover or a concurrent change is invisible to the exit status                              |

### Upgrade opportunities

None beyond what the PR adopts (`triggers deploy --show-diff`, available in the pinned 4.176.0).

### Checked and correct

- Per-environment equivalence of build, upload and go-live with the old copies, step by step;
  the five intentional differences are listed in the PR body.
- No `${{ }}` inside any `run:` script of `deploy-workers.yml`; event and input text goes
  through `env:`.
- Concurrency: no workflow-level group in the called workflow; go-live's group evaluates to
  `go-live-staging-<caller ref>` / `go-live-production`, still equal to `rollback.yml`'s.
- Token scoping: `CLOUDFLARE_API_TOKEN` only on the upload steps and the stage, promote and
  restore steps; never in `build`.
- `triggers deploy` runs only in `promote_one`, after the verify step; the stage writes
  `api_live`/`www_live` before its first `versions deploy`; restore runs on any failure and
  handles a failed or cancelled promote per Worker.
- Clean-up bound: 2 calls x (15 + 2 + 15) s per Worker, 128 s for both, inside 285 s; the hang
  test finishes in about 2 s.
- Audit: same command as CI (`bun audit --audit-level=high`, no `--ignore`), before the build,
  skipped on a redeploy via `audit: ${{ inputs.action == 'create' }}`; local run reports no
  vulnerabilities.
- Re-running a single called job: GitHub re-runs the chosen job and its dependants and keeps
  the others' outputs (re-run docs), so `deploy / go-live` re-runs reuse `build_id` and the
  upload's versions as before.

## Round 1 resolution

| #    | Done                                                                                                                                                                   | Verified                                                                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1    | New test compares `deploy-workers.yml`'s `go-live.env` keys with `GO_LIVE_ENV`, the variables `go-live.sh` reads; the harness asserts it fills each of them.           | Removing `WWW_URL:` from the job fails the new test (positive control, restored); `bun run test:deploy`: 53 pass. |
| 2    | `.claude/rules/deployment.md` and `docs/deployment.md` now state the root-job exception (`!failure() && !cancelled()`, no `needs`, the caller's `deploy` job decides). | Read both against `deploy-workers.yml`'s `build` job.                                                             |
| Nits | Not changed, for the reasons given with each.                                                                                                                          |                                                                                                                   |

## Review Round 2

Scope: commit 9ae67bf, the round 1 fixes only.

| #   | Round 1 finding                       | Status                                                                                                                                                                                                                              |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | go-live tests not tied to the job env | **Resolved.** The new test compares the go-live job env keys with `GO_LIVE_ENV` exactly, so an added key without a harness value fails too; the harness asserts it fills each one. Positive control (dropping `WWW_URL:`) fails it. |
| 2   | docs state a rule the root job breaks | **Resolved.** Both docs now name the root-job exception and why; the wording matches `deploy-workers.yml` build job and its comment.                                                                                                |

### Summary

Both fixes are correct and canonical (`Bun.YAML.parse` and `Array.prototype.toSorted`, both in the pinned Bun 1.5.0; 53 tests pass). No new Important, Minor or Nit findings.

### Important

None.

### Minor

None.

### Nits

None.

### Checked and correct

- `GO_LIVE_ENV` matches the variables `go-live.sh` header lists for the job (the Cloudflare credentials and `PROMOTE`/`*_LIVE` are step-level env, rightly outside it).
- Splitting the harness env into the job part and the runner part changes no test input: `overrides` still applies before the assertion, so a test that overrides a key keeps it.

## Review Round 3

Scope: commit 214e663, the fix for the CI typecheck failure on the round 1 test.

| #    | Earlier finding                                 | Status                                                                                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1-1 | go-live tests not tied to the job env           | **Resolved** (round 2), now also typechecks                                                                                                                                                                                                                                                          |
| R1-2 | docs state a rule the root job breaks           | **Resolved** (round 2)                                                                                                                                                                                                                                                                               |
| R2   | "`toSorted` is in the pinned Bun, so canonical" | **Wrong.** Bun runs it, but `bun check -p .github/actions` types against the root `tsconfig.json` (`target: ES2022`, no `lib`), whose default lib has no ES2023 `Array.prototype.toSorted`; CI's Lint job failed with TS2550 on PR run 51011274064. Round 2 checked the test run, not the typecheck. |

### Summary

The fix sorts copies: `Object.keys()` already returns a new array, and `[...GO_LIVE_ENV].sort()` leaves the shared constant untouched. Typecheck, oxlint, oxfmt and the 53 go-live tests pass locally. No new findings.

### Important

None.

### Minor

None.

### Nits

None. Raising the root `target` to ES2023 to allow `toSorted` would change the workspaces' compile target for one test line; not worth it.

### Checked and correct

- `GO_LIVE_ENV` is not mutated, so the harness assertion that reads it later is unaffected.
- `bun run typecheck` (the step that failed in CI) passes with the change.
