# Agent Instructions

## Package Manager
- **ALWAYS use `bun`** - never use npm, yarn, or pnpm
- Use `bun add`, `bun install`, `bun run`, `bunx`
- Lock file is `bun.lock` (not package-lock.json or yarn.lock)

## Dependency Versions
- **ALWAYS pin exact versions** - no `^` or `~` prefixes
- Example: `"wrangler": "4.14.1"` not `"wrangler": "^4.14.1"`

## Tool Version Sync
- Tool versions are managed centrally in `.mise.toml` (single source of truth)
- Hugo and Bun versions are read from `.mise.toml` by:
  - Pre-built devcontainer images (via mise)
  - every CI and deploy job, via `jdx/mise-action` in `.github/actions/setup`
- When updating tool versions, edit `.mise.toml`, run `mise install` (it rewrites
  `mise.lock`, which pins each download's sha256) and commit both: CI installs with
  `--locked` and fails on a version missing from the lockfile
- mise itself is not pinned on CI: `.github/actions/setup` installs the newest
  release at least 7 days old, verified against its signed packslip

## Git Guards
- Never push to `master` (it deploys staging): push a feature branch and open a PR.
  The `pre-push` hook `.githooks/protect-master.sh` (turned on by `bun install`)
  refuses any push that updates or deletes `master` or `main`, a deny rule refuses
  `git … --no-verify`, and `gh pr merge` asks. It is skipped by `--no-verify` outside
  Claude Code, a `core.hooksPath` override, or a checkout without `.githooks/` or where
  `bun install` never ran.
- Once `master` has its ruleset (docs/deployment.md, "Claude Code", step 1), every merge
  uses the admin bypass: `gh pr merge --admin` for a single PR. A stack cannot bypass as a
  whole (`gh stack merge` or its top PR): merge it from the bottom, one PR at a time, with
  `gh api -X PUT repos/gatezh/blog/pulls/<bottom>/merge-async -F bypass_rules=true -f merge_method=merge`,
  and poll `…/merge-async/<details.uuid>` until `.status` leaves `pending` (a 202 is only
  accepted; `failed` gives the reason in `.details.message`).
- A Stop hook (`.claude/hooks/require-green-pr.sh`) will not let a session end while
  a PR it pushed has merge conflicts or failing CI, or CI is running unwatched.

## Pull Requests
- Title: a Conventional Commit summary. The description follows
  `.github/pull_request_template.md` (What / Why / Changes / Notes / Verification):
  concise, intent and impact, never a restated diff. Tick a Verification box only for a
  command actually run.

## Pre-Completion Checks
Before finishing any feature or change, **ALWAYS run verification**:
- `bun run check` from root — lint, workflow lint (actionlint), format, Hugo
  template format, typecheck, production build, `bun dedupe --check` (no
  removable duplicate in `bun.lock`) and `check:extra` (the hook and deploy
  preflight table tests, and the client-config assertion). This is the exact gate CI runs; running the individual
  commands instead misses the format checks and ships a red build.
- `bun run test` from root — the go-live action tests, API tests (Bun and workerd) and
  the Playwright suite.
