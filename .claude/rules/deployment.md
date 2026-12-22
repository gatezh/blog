---
description: Build commands, deployment workflow, and required GitHub secrets/variables
---

# Build Commands

## Root Level (Monorepo)

- `bun install` - Install all workspace dependencies
- `bun run dev` - Run Hugo dev server
- `bun run dev:api` - Run the API Worker locally
- `bun run build` - Build Hugo site
- `bun run build:api` - Build the API Worker (dry-run)

## Web App (services/www)

- `bun run dev` - Development server with drafts
- `bun run build` - Production build

## API Worker (services/api)

- `bun run dev` - Run worker locally (reads the repo-root `.env.local`)

# Deployment

Deployment is handled via GitHub Actions only. There is deliberately no local
`deploy` script: a local build reads `.env.local`, whose localhost `baseURL` and
always-pass Turnstile test keys must never reach a deployed Worker. See
`docs/deployment.md` for the full setup and the planned Worker rename.
No deploy-capable Cloudflare credential is kept locally, and Claude Code's deny
rules and MCP hook refuse local deploys (docs/deployment.md, "Deploy policy").

- `deploy-staging.yml` — push to `master` (or dispatch) → staging
  (`staging-www.gatezh.com`).
- `release.yml` — manual dispatch → `v*` tag → production. **The only
  production path**; `action: redeploy` rolls back to an earlier tag.
- `rollback.yml` — manual dispatch → puts a Worker of either environment back
  on a version Cloudflare already holds (no rebuild); it shares the `go-live`
  job's concurrency group, so it waits for at most one go-live, never for CI.
- Both run `preflight → ci → deploy` (release adds `target`
  beside `preflight`, which resolves the commit to ship from `github.sha`, and
  `release` after `ci`, which tags that SHA). `deploy` calls the reusable
  `deploy-workers.yml` (`build → upload → go-live`, shown as `deploy / …`),
  with the environment's names as inputs and every secret passed by name and
  declared `required` (never `secrets: inherit`); it has no concurrency group
  of its own except go-live's lock. Change the build, upload and go-live once,
  there. `preflight` checks the
  environment's config before CI; in staging it also skips CI when a pull
  request run already passed on the same tree (a `tested-tree-*` artifact from
  `ci.yml`'s lint job, from a same-repo branch only: a fork's PR runs its own
  `ci.yml`). `build` runs CI's `bun audit` (a redeploy skips it), builds www
  and hands
  `services/www/public` over as an artifact; `upload` puts that site and the api
  up with `wrangler versions upload`; `go-live` reads what is live, stages both
  new versions at 0% (api first), verifies them
  through a `Cloudflare-Workers-Version-Overrides` header, then promotes each
  (api first), running its `triggers deploy` just before its `@100%`. The
  checks first wait for www's `build-id` meta (run id and
  attempt, not the commit, which a redeploy of the live commit shares) and the
  api's `Worker-Version` header to name the new versions: a missed override falls
  back to the live version silently. After any failure, restore takes out each
  version this run staged and did not promote (only while the deployment is
  still this run's pair, every wrangler call bounded to fit the cancel
  window), and prints the rollback command for a Worker whose promote landed.
  `CLOUDFLARE_API_TOKEN` goes on the steps that call
  Cloudflare, never a job's `env` (setup runs npm code), and never in
  `build`, which runs the site build in a job of its own (a step is not an
  isolation boundary, see docs/deployment.md). CI
  cannot create a Worker — create it in the dashboard first (docs/deployment.md, "Upload, then
  promote").
- A called workflow's root job (`deploy / build`) has no `needs` and uses
  `if: ${{ !failure() && !cancelled() }}`: a skipped `ci` in the caller would
  skip it otherwise, and the caller's `deploy` job decides whether it runs.
- Every other job below one that can be skipped needs an explicit
  `if: ${{ !cancelled() && needs.<job>.result == 'success' }}`: the default
  `success()` covers the whole `needs` chain, so a skipped `ci` would skip the
  deploy.
- Both run the whole of `ci.yml` (`workflow_call`, `ref` input) on the shipped
  commit before deploying, unless staging's `preflight` finds a passing pull
  request run of the same tree, or release's `target` finds a staging run that
  passed every `ci / ` job on the commit (else a tested tree). Both lookups
  share `.github/actions/find-tested-tree` (`find.sh`, tested by
  `find.test.sh`); a failed lookup runs CI. A redeploy skips CI.
- Shared steps live in composite actions under `.github/actions/` (`setup`,
  `check-deploy-config`, `go-live`), referenced as `uses: $/...` — GitHub's
  self-repository syntax, which loads them from the workflow's own commit even
  when a job has checked out an older tag. `go-live`'s logic is
  `go-live/go-live.sh`, tested by `go-live.test.ts` (`bun run test:deploy`,
  part of `bun run test`) against stubbed wrangler and curl, and
  `check-deploy-config`'s is `check.sh`, tested by `check.test.sh` (`bun run
  check`); change the shared deploy steps there, not in the workflows.
  `deploy-workers.yml` loads them with `$/` too; callers call it, like
  `ci.yml`, with `./` so actionlint checks the inputs and secrets they pass.
- Only the Release workflow's tagging job gets `contents: write`; every
  checkout sets `persist-credentials: false`.

Deployed Worker names are `gatezh-com` and `gatezh-com-email-worker` and do not
match the directory names. Renaming them (to `gatezh-www-*` / `gatezh-api-*`)
is planned in docs/deployment.md ("Remaining") — a cutover, not an edit. Each
`wrangler.jsonc` names them in `env.staging` / `env.production`; its top-level
`name` (`*-local`) is a placeholder only `wrangler dev` uses, so every wrangler
command that should reach a deployed Worker passes `--env`. The api has no hostname: only www's `API` binding reaches it. Every Worker sets `workers_dev` and
`preview_urls` to false in `wrangler.jsonc`; a dashboard toggle does not
survive a deploy.

## Configuration

Every runtime value comes from the `staging` / `production` GitHub
Environment the deploy job runs in — tables in `docs/deployment.md`. Nothing
deployed reads `hugo.yaml`'s `baseURL`; it is a local-dev default.
The www Worker's script only forwards `/api/contact` to the api (its `API`
binding, one per env) and it has no `vars`: staging differs from production
only by being built with `HUGO_ENVIRONMENT=staging` (adds noindex to
`_headers`).

**This repo is public and so are its Actions logs.** Variable values are printed
there; secret values are masked. Anything not meant to be public — email
addresses included — is a secret, never a variable.

Cloudflare credentials:

- `CLOUDFLARE_API_TOKEN` (secret) - Workers Admin + gatezh.com Workers Routes Edit; see docs/deployment.md.
  Meant to be an environment secret in `staging` and `production`; it is still a
  repository secret until the owner moves it (docs/deployment.md, "Cloudflare API token").
- `CLOUDFLARE_ACCOUNT_ID` (variable) - must stay a **repository** variable:
  `deploy-staging.yml`'s job `if`s read it before `environment:` applies, so moving it
  into an environment silently skips every staging deploy.
