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
  - CI and deploy jobs, via `jdx/mise-action` in `.github/actions/setup`. Each job
    installs only what its `tools:` input names (default Bun and Hugo, `all` in CI's
    lint job, `bun` where nothing else is needed): a step that needs another
    pinned tool adds it there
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
- A commit hook (`.claude/hooks/run-gate.ts`) runs `bun run lint`, `format:check`,
  `format:hugo:check` and `typecheck` before `git commit`, in the repo the commit targets;
  do not run them again first. The build and tests stay CI's job.
- A Stop hook (`.claude/hooks/require-green-pr.sh`) will not let a session end while
  a PR it pushed has merge conflicts or failing CI, or CI is running unwatched.
- A `PreToolUse` hook (`.claude/hooks/guard-attribution.sh`) refuses a commit or a PR,
  issue or release message that credits Claude: `attribution` covers only what Claude
  Code adds itself.

## Working style
- Do not ask before committing, pushing a feature branch or opening the PR. Commit each
  logical group as it is done and never end a turn with your own work uncommitted;
  `git add` explicit paths.
- Push to `github` and open the PR yourself (`gh` is logged in); stack dependent
  branches with the `stacked-prs` skill. Pushing to `master`, merging and deploying stay
  as "Git Guards" rules them.
- When `gh`, `wrangler` or the `cf` CLI can do it, do it instead of handing over manual
  steps, within the rules above. Only key or secret creation, and dashboards no tool
  reaches, go to the owner.
- Cloudflare reads run freely; live writes (DNS records, the MCP's `execute`, `--force`)
  need the owner's go-ahead in the conversation, with the exact command shown first
  (`--dry-run` where `cf` offers it).
- Never report something blocked, missing or unavailable without a probe (the CLI's list
  command, `curl -sI`, a retry).

## Comments and docs earn their lines
Applies to every commentable file (TypeScript, Hugo templates `{{/* */}}`, CSS, shell,
workflow YAML) and to docs.
- Write the **why**, never the what. If deleting a comment loses nothing the code already
  says, delete it.
- One or two lines; three only when the behaviour is genuinely subtle. A paragraph of
  rationale belongs in `docs/` (linked) or the commit message.
- Cut: restated code and section labels, change history, the measurement narrative behind
  a number (keep the number), approaches already rejected, ceremonial JSDoc,
  commented-out code, and references to plan, task or report files.
- Keep, compressed: security constraints, platform limits and budgets, upstream bugs and
  spec quirks, load-bearing numbers, deliberate trade-offs, issue references. A comment
  saying "deliberate" or "do not" exists because someone got it wrong once: compress it,
  never drop it.
- Write shared rationale once, where it is enforced, and point to it elsewhere. When you
  change code a comment describes, grep the old term before you finish.
- Docs are succinct too: say a thing once, in the doc that owns it.

## Tests earn their place
- A test earns its place by guarding something a visitor or a deploy depends on. Test
  behaviour through what the code exposes (a response, a rendered page), never its source:
  no test reads a source, style or template file to assert a string is in it.
- Before adding a test, find the one that already loads that page or calls that route and
  add an assertion there. A new page load or setup must guard something no existing test
  can.
- Test at the cheapest layer that can catch the failure: unit, then end to end. End to end
  only for what needs the real stack.
- Variants of one behaviour are one table (`test.each`, or a loop with `expect.soft`), not
  a test each.
- No extra browser projects, viewports, colour schemes or screenshot pages without a
  stated reason; set them inside the few tests that need them.
- Keep tests fast: fill fields instead of typing key by key, fake timers instead of real
  waits, the smallest seed that shows the behaviour.
- A pruning commit lists every cut under Deleted (covered by <test>), Merged (into
  <test>), Moved down (to <file>) and Made cheaper.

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
