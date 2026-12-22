# CI gates every deploy, and reuses a tested tree — review (PR #208)

Reviewed `ci/gate-deploys-reuse-tree` against `master` (`626214a`): the convoy recipes
`ci-gates-every-deploy` v2 and `ci-reuse-tested-tree` v2 applied to `.github/workflows/ci.yml`,
`deploy-staging.yml`, `release.yml`, a new `.github/actions/find-tested-tree` (action, `find.sh`,
`find.test.sh`), `package.json` `check:extra`, `docs/deployment.md` and
`.claude/rules/deployment.md`. Compared with gatezh/vysotska.com `master`, which reads `PRESENT`
for both recipes. Versions: actions/checkout v7.0.1, actions/upload-artifact v7.0.2 (both
unchanged), actionlint 1.7.12, gh CLI as on the runner image.

## Review Round 1

### Summary

The change does what both recipes ask, and both Detects now read `PRESENT`: `ci.yml` takes a
`ref`, the release resolves the commit in a read-only `target` job from `github.sha` (or the
redeploy's tag), runs CI on that SHA, and tags exactly it, reusing a tag on a re-run; staging and
release skip CI only on proof, through one tested lookup that falls back to CI on any API
failure. The API calls were probed against this repository. No Important or Minor findings; two
nits.

### Important

None.

### Minor

None.

### Nits

- `docs/deployment.md`, "Upload, then promote" step 1 still says `preflight` runs "before CI or
  anything else"; in the release, `target` now runs beside it. Still before CI, so nothing is
  wrong for a reader deciding what gates a deploy.
- `deploy-staging.yml`: the preflight step's comment no longer says why only same-repo runs count;
  that reason now lives once, in `find.sh`, next to the check itself. Fine as is.

### Native-first audit

| Custom piece                                            | Built-in checked (where)                                                                                                                                          | Verdict                                                                                                                                                    |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find-tested-tree` lookup (marker artifact + run check) | Merge queue (needs an organization-owned repo; gatezh is a user account), required status checks (gate the PR, not the deploy), `workflow_run` (no tree identity) | **Keep**: GitHub has no "this tree already passed" primitive                                                                                               |
| Release's staging-run lookup                            | Same; `actions/download-artifact` across runs needs a run id, which this lookup is what finds                                                                     | **Keep**                                                                                                                                                   |
| In-workflow `github.ref` check on `target` / `release`  | Environment deployment-branch rules (enforced here, public repo; already on both environments)                                                                    | **Keep** both: the environment refuses only jobs that name it; `target` and `release` name none, so the `if:` is what stops a branch dispatch from tagging |
| `ci.yml` as a callable workflow                         | `on.workflow_call` with `inputs` (GitHub "Reusing workflows")                                                                                                     | Native                                                                                                                                                     |
| Re-run tag reuse (`git tag --points-at`)                | GitHub keeps `GITHUB_SHA` on a re-run ("Re-running workflows and jobs")                                                                                           | Native input, minimal glue                                                                                                                                 |

### Checked and correct

- `ci.yml`: `inputs.ref` is empty on `pull_request` and from staging, so checkout keeps its
  defaults; pull requests run the same jobs. The marker step's `github.event_name ==
  'pull_request'` is false inside a deploy's call (the caller's event), so deploys never record
  a tree. Concurrency group already falls back to `run_id`.
- `release.yml` job graph (yq): roots are `preflight` and `target`; `ci` needs both and runs only
  for a `create` without `ci_passed`; `release` needs all three with `!failure() && !cancelled()`
  and the `master` ref check; deploy jobs need `release`. Off `master`, `target` skips and
  `release`'s ref check stops the tag even though a skipped job does not set `failure()`.
- Redeploy validation moved to `target` with no lost check: semver, tag exists (probe:
  `gh api repos/gatezh/blog/git/ref/tags/v0` → 404, `…/v0.4.13` → commit, so the endpoint is an
  exact match, not a prefix), ancestry against `origin/master` (checkout with `fetch-depth: 0`
  fetches all branches and tags), and the `env.production` guard, now read from the checked-out
  tag.
- Tagging: idempotent `gh release view`/`create` at `target`'s SHA, then the tag's commit is
  compared with the SHA before anything deploys. The `--points-at` lookup keeps `|| true` inside
  the substitution (`release-tag-lookup-pipefail`).
- Staging-run lookup probed live: the runs filter returns run 50995293111 for `626214a`; its
  `ci` was skipped for a tested tree, so the `ci / ` prefix count is `0 0` and the step falls
  through to the tree lookup, as intended. Called-workflow job names are `<caller job> / <job>`
  (vysotska run 50967031391: `deploy / build-www`), so `ci / Lint` and `ci / Test (Browser)`
  match the prefix.
- `find.sh` / `find.test.sh`: identical to vysotska's tested copy; 10/10 cases pass locally, and
  `check:extra` runs it in CI. `lint:actions` shellchecks both.
- Staging: `preflight` stays the only root, names the `staging` environment (policy: `master`
  only, enforced on this public repo), outputs `tested_run`; `build`'s explicit `if:` accepts a
  skipped `ci` only with that output set. Concurrency unchanged (per-ref group, no cancel).
- Security: `target` holds `actions: read` + `contents: read` only, `release` alone writes; no
  secret reaches CI or the lookups; inputs reach shell through `env:` only.
- `bun run check` (includes actionlint, shellcheck, format and the new test) passes.
