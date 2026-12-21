# Agent Instructions

## Package Manager
- **ALWAYS use `bun`** - never use npm, yarn, or pnpm
- Use `bun add`, `bun install`, `bun run`, `bunx`
- Lock file is `bun.lock` (not package-lock.json or yarn.lock)

## Dependency Versions
- **ALWAYS pin exact versions** - no `^` or `~` prefixes
- Example: `"wrangler": "4.14.1"` not `"wrangler": "^4.14.1"`
- Type checking is Bun's `bun check`, not `tsc`; in a `package.json` that has a `check`
  script it needs `--no-script`, or it runs that script. The `typecheck` scripts use
  `bun check -i`, which caches results in gitignored `*.tsbuildinfo` files and rechecks
  only what an edit affects; `-f` ignores the cache (CI never has one). The `typescript`
  pin is for the editor: keep it equal to `bun -p process.versions.typescript`.
- The API's Worker types (`services/api/worker-configuration.d.ts`) are generated from
  `wrangler.jsonc` on every `bun install`; never open the file (about 550 KB).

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
  refuses any push that updates or deletes `master` or `main`, and a deny rule refuses
  `git … --no-verify`. It is skipped by `--no-verify` outside Claude Code, a
  `core.hooksPath` override, or a checkout without `.githooks/` or where `bun install`
  never ran.
- Merging (`gh pr merge`) and releasing (`gh workflow run`) have no ask rule, so
  autonomous runs do not stall: auto mode's classifier blocks merging an unapproved PR
  and production deploys unless the owner names the action and its target (the PR, the
  release); an approval covers one action unless the owner makes it standing. In Manual
  mode they still prompt: no allow rule covers them. `gh workflow run release.yml`
  and `rollback.yml` deploy production (rollback.yml staging too);
  `deploy-staging.yml` deploys staging.
- **Never deploy from local** or work around the deploy guards (docs/deployment.md,
  "Deploy policy"); the local build check is `bun run build` (`build:api` is a wrangler
  dry run).
- **Never create or use a deploy-capable Cloudflare credential locally**: no
  `wrangler login`, no `CLOUDFLARE_API_TOKEN` in `.env*`.
- A Stop hook (`.claude/hooks/require-green-pr.sh`) will not let a session end while
  a PR it pushed has merge conflicts or failing CI, or CI is running unwatched.
- A `PreToolUse` hook (`.claude/hooks/guard-attribution.sh`) refuses a commit or a PR,
  issue or release message that credits Claude: `attribution` covers only what Claude
  Code adds itself.

## Pull Requests
- Title: a Conventional Commit summary. The description follows
  `.github/pull_request_template.md` (What / Why / Changes / Notes / Verification):
  concise, intent and impact, never a restated diff. Tick a Verification box only for a
  command actually run.

## Pre-Completion Checks
Before finishing any feature or change, **ALWAYS run verification**:
- `bun run check` from root — lint, workflow lint (actionlint, plus shellcheck on the
  scripts in `.github/actions/`, `.claude/hooks/` and `.githooks/`), format, Hugo
  template format, typecheck, production build, `bun dedupe --check` (no
  removable duplicate in `bun.lock`) and `check:extra` (the hook and deploy
  preflight table tests, and the client-config assertion). This is the exact gate CI runs; running the individual
  commands instead misses the format checks and ships a red build.
- `bun run test` from root — the go-live action tests, then every workspace's `test`
  one after another (API: Bun and workerd), reporting every failing workspace.
- `bun run test:e2e` from root — the Playwright suite.
