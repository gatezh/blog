# Deployment Guide

How gatezh.com is configured and deployed.

## Deployment model

| Path                 | Trigger                    | Target                                         |
| -------------------- | -------------------------- | ---------------------------------------------- |
| `deploy-staging.yml` | push to `master`, dispatch | staging                                        |
| `release.yml`        | manual dispatch → `v*` tag | production                                     |
| `rollback.yml`       | manual dispatch            | either, back to an uploaded version (no build) |

Same model as the other projects on this stack: merging to `master` deploys
staging; production only ever runs a tagged release. Both deploy workflows
build, upload and go live through one reusable workflow, `deploy-workers.yml`
(`workflow_call`): each keeps only its trigger, `preflight`, CI call,
concurrency group and (the release) its `target` and tagging jobs, and calls it
as a job named `deploy`. Its inputs are `environment` (`staging` or
`production`, the GitHub environment and the wrangler env), `commit` (the SHA
every job checks out and builds), `version` (the release, empty for staging),
`url` (the site) and `audit` (below). Each secret goes in by name and is
declared `required`, so a caller that forgets one fails actionlint; an
unpassed secret would otherwise arrive empty with no error. Its jobs show in
runs and in **Re-run failed jobs** as `deploy / build`, `deploy / upload` and
`deploy / go-live`.

Both deploy workflows run the whole of CI (`ci.yml`: `bun run check`,
`bun run test` and `bun run test:e2e`) on the commit they ship before deploying it, so nothing reaches
staging or production without the checks and tests a pull request runs.
`cleanup-pr-caches.yml` deletes a pull request's Actions caches when it closes.

**Releasing:** Actions → **Release** → Run workflow (from `master`) →
`action: create` and a bump level. It resolves the `master` commit the run
started on, runs CI on it, then tags that commit and generates release notes,
deploys both Workers and verifies production. A CI failure leaves no tag
behind. Each Worker version is labelled with the release tag
(`wrangler versions upload --tag`), so the dashboard's **Deployments** list
says which release every version is.

### CI before every deploy

- Staging and a new release both run `ci.yml` (`workflow_call`) on the exact
  commit they ship, unless CI already passed that code:
  - staging skips it when a pull request run already passed the same tree
    (step 1 of "Upload, then promote" below);
  - a release skips it when a successful staging push run of the commit
    passed every `ci / ` job, or failing that, when a pull request run passed
    its tree. The run summary links the run it relied on.

  Any failed or empty lookup runs CI; no lookup failure fails a deploy.

- A redeploy (`action: redeploy`) skips CI: that tag passed CI when it was
  released, and a rollback mid-incident must not wait on a flaky test, a newer
  `ci.yml` the old tree cannot satisfy, or an advisory published since against
  its `bun.lock`.
- A deploy of a new commit runs CI's `bun audit --audit-level=high` itself,
  before `deploy / build` builds: a reused CI pass can be weeks old, and
  advisories appear without the tree changing. A redeploy skips it (the
  release passes `audit: false`), for the reason above. The release tags
  before it deploys, so a `create` whose only failure is this audit leaves a
  tag that shipped nothing: fix `bun.lock` and create a new release.
- **Re-run all jobs** on a release ships the commit the run started on (GitHub
  keeps `GITHUB_SHA` on a re-run), not today's `master`, and reuses the
  `vX.Y.Z` tag the first attempt already put on it instead of bumping a second
  one. On a `create` it runs CI again first, unless the lookups above find it
  passed.
- Every hand-started deploy, release or rollback runs only from `master`. The
  `staging` and `production` environments admit only `master`, and GitHub
  enforces deployment-branch rules on this public repository (on a private one
  they need a paid plan). The release's `target` job also checks the ref, so a
  branch dispatch tags nothing. This stops an accidental dispatch, not someone
  with write access: a branch dispatch runs that branch's copy of the
  workflow.

### Deploy policy

- Deploys run only in CI: `deploy-staging.yml` (push to `master`) ships
  staging, `release.yml` (manual dispatch, `v*` tag) ships production, and
  `rollback.yml` rolls either back. There is no local deploy command; do not
  add one.
- The only deploy-capable Cloudflare credential is the `CLOUDFLARE_API_TOKEN`
  GitHub secret. Never create one on a developer machine or devcontainer: no
  `wrangler login`, no write-scoped `cf auth login`, and no
  `CLOUDFLARE_API_TOKEN` in `.env` / `.env.local`, which the `cf` CLI loads
  automatically.
- To debug, use read-only access: the dashboard,
  `cf auth login --scopes <read-only scopes>`, or a token with read
  permissions only.
- The Cloudflare MCP signs in as a person and can do whatever that person can,
  deploys included. Authorize it without the Workers write permissions where
  possible, and use it to read and provision, never to deploy.
- Claude Code guards, in `.claude/settings.json`: deny rules on wrangler and
  `cf` deploys, version uploads, rollbacks, secrets, deletes and logins in every
  launcher and path form (and on a dry-run build turned real); ask rules on
  `curl` / `wget` to `api.cloudflare.com`; and a `PreToolUse` hook
  (`.claude/hooks/block-cloudflare-deploy.sh`) that refuses deploy writes
  through the Cloudflare MCP. They also deny the read-only
  `wrangler deployments list`: use the dashboard. They stop mistakes; the
  credential rule above is the control.

### Upload, then promote

Both deploy workflows run in stages, and change their environment in two
phases with Cloudflare's
[Worker versions](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/):

1. `preflight` checks the environment's variables and secrets
   (`.github/actions/check-deploy-config`) before CI or anything else runs. In
   staging it also skips CI when a pull request run already passed on exactly
   the same tree: `ci.yml`'s lint job uploads a `tested-tree-<tree hash>`
   artifact on every pull request run, and a merge commit with that tree has the
   same files. The run summary links the pull request run it relied on. The
   lookup is `.github/actions/find-tested-tree` (tested by `find.test.sh` in
   `bun run check`), shared with the release; the marker is kept 30 days, after
   which the deploy runs CI. Only a
   run from one of this repository's branches counts: a pull request from a
   fork runs the fork's `ci.yml`, which could upload a marker for any tree. In a
   stack of pull requests only the top one runs the browser tests and leaves a
   marker
   ([stacked pull requests](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/optimizing-ci-for-stacked-pull-requests)),
   so merging part of a stack runs CI in full.
2. `deploy / build` builds www, in a job that never references the Cloudflare
   token, and hands `services/www/public` to `upload` as an artifact.
   `deploy / upload` uploads that site and the api with
   `wrangler versions upload`: new versions that serve no traffic. It takes
   each version id and Worker name from wrangler's own output file, so the
   override below names the Workers wrangler deployed to.
3. `deploy / go-live` runs only when the upload succeeded. It reads which
   version each Worker serves at 100% (`wrangler deployments status --json`),
   then deploys each new version at **0%** beside it, api first
   (`wrangler versions deploy <new>@0% <live>@100%`). That also syncs the
   non-versioned settings (logpush, observability, tail consumers) from the
   commit's config, which nothing below undoes. No routes or custom domains
   change here: see step 4.
4. It then checks the staged versions on the real hostnames. Every request
   carries a
   [`Cloudflare-Workers-Version-Overrides`](https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/)
   header naming both Workers, which reaches a version at 0%. An override that
   is not applied falls back to the live version without any error, so the
   checks first wait until www's `build-id` meta (the run id and attempt that
   built it) and the api's `Worker-Version` header at `<site>/api/health` (its
   `version_metadata` binding, reached through www's binding) both name the new versions. Not the commit: a redeploy of the live
   commit would let the live version pass for the new one. The override
   spreads unevenly, so a later request can still land on the live version:
   every check that reads the staged versions (the served build-id, headers,
   404, form, robots) is retried until it passes, all on one budget of 12
   retries 5 s apart, so several failing checks still stop after a minute.
   The zone's settings (AI crawlers, HTTPS) are read once. Only
   when every check passes does it promote, api first. Each Worker's promote
   first runs `wrangler triggers deploy --show-diff` (still labelled
   experimental): a version upload applies no routes, custom domains or
   workers.dev, and `triggers deploy` replaces the Worker's whole set with the
   commit's at once, with nothing to undo it, so it runs only here, after the
   checks. `--show-diff` logs what it replaced, the record for putting it back
   by hand. It uploads no assets but fails unless www's `assets.directory`
   exists, so `go-live` creates an empty `public/` first. Then the version goes
   to 100%, `deployments status` must show it alone there, and once both are
   promoted the job confirms that plain requests reach them. Routes and custom
   domains therefore change at the promote: the checks run on the hostnames
   that already exist, so a new one is checked only after it is live.
5. After any failure, a last step looks at each Worker (www first) and takes
   out a version this run staged and did not promote: when the deployment is
   still exactly this run's pair, it redeploys the live version alone at 100%,
   so the override stops reaching the staged one. A Worker whose promote landed
   stays live, and the summary prints the `rollback.yml` dispatch that puts
   back what it served before (re-running `go-live` may be the better fix). A
   deployment that changed since the stage (a later deploy, a rollback) is
   left alone. It runs on the failure itself, not on the stage's output: a
   cancel after Cloudflare applied the split leaves no output, and the stage
   records what was live before it changes anything. A part-way promote leaves
   at most the api newer than the site, which the api-first order already
   requires to work, and re-running `go-live` finishes it.

   The clean-up is bounded: a cancelled run gives it 285 s (GitHub's 5-minute
   cancellation window less the runner's reserve), and wrangler sets no
   request timeout of its own. Each wrangler call on that path is cut at 15 s
   and tried once more 2 s later: at most 64 s per Worker, 128 s for both.

   What a failed run does not restore: the triggers of a Worker whose promote
   ran, and the non-versioned settings the 0% stage synced (step 3). There is
   no D1 database, so no migration to undo.

`deploy-workers.yml` runs steps 3 to 5 through one composite action,
`.github/actions/go-live`, the checks included (staging must be noindex,
production indexable). The action's script, `go-live.sh`, is tested by
`go-live.test.ts` (`bun run test:deploy`) against stubbed wrangler and curl.
The stubbed Cloudflare applies an override only for the Worker names that
`wrangler.jsonc` deploys, and the test reads the environment and URL each
caller passes.

`go-live` reads what is live itself, so re-running it on any run (including an
older one, to roll back) stages beside what is live now.

While the checks run, anyone who sends the override with the staged versions'
ids reaches them, on production too. The ids are not secret: this repository's
Actions logs are public, and `upload` (wrangler's `Worker Version ID:`) and
`go-live` print them. That exposure is accepted. The staged versions are the
ones about to be promoted, built from a public commit, and the window lasts as
long as the checks, about a minute: when a check fails, the versions that
failed it are taken out at once rather than left at 0% for anyone with the
override. Nothing Cloudflare offers restricts who may send an override.

So a failed upload, for example a Cloudflare API error during the asset upload,
leaves the environment untouched: re-run the failed jobs, unless a later run
has deployed since. That works for 3 days, while the built site's artifact
lasts; after that, re-run all jobs, which builds it again. A failed promote
never leaves the site newer than the api.

Each job adds its own runner start-up and setup (checkout, mise, `bun
install`), so a step that marks no new stage stays a step: `preflight` decides whether CI runs, `build` keeps the build away
from the Cloudflare token, `upload` changes nothing live, and `go-live` is the
one job that does. Every job below `ci` states its condition on
its direct `needs`: with the default `success()`, a skipped `ci` would skip
every job after it. `deploy / build` has no `needs` inside the called workflow,
so it states `!failure() && !cancelled()` instead (a skipped `ci` in the caller
would skip it too), and the caller's `deploy` job decides whether it runs.

Two consequences:

- **A Worker must exist before CI can upload to it.** Cloudflare rejects
  `versions upload` as a Worker's first upload
  ([Limits → First upload](https://developers.cloudflare.com/workers/versions-and-deployments/deployment-management/#first-upload)).
  Create a new Worker in the dashboard first (see the rename below).
- Wrangler runs directly (`bunx wrangler`), not through
  `cloudflare/wrangler-action`, unlike the other projects on this stack: the
  action adds `--var` only to `deploy` commands, and the version id comes from
  Wrangler's machine-readable output (`WRANGLER_OUTPUT_FILE_PATH`).

### Rolling back

A failed check promotes nothing, so it needs no rollback. After a failed
promote, the run summary prints the `rollback.yml` command for each Worker
whose promote landed (see above). To go back from a version that passed its
checks:

- **Staging, by re-run:** re-run `deploy / go-live` (`go-live` in runs from
  before `deploy-workers.yml`) on the newest successful run that
  is older than the run of the commit staging serves now. It stages that run's
  versions at 0% beside today's, checks them and promotes them; no Cloudflare
  token is needed. Read the live commit from the site itself: runs are listed
  by creation and a re-run keeps its place, so the newest successful run is
  not always the live one. GitHub re-runs only runs under 30 days old.

  ```bash
  # Add the CF-Access-Client-Id/-Secret headers once staging-www sits behind Access.
  live=$(curl -sf https://staging-www.gatezh.com/ | grep -o 'build-commit[^>]*' | grep -oE '[0-9a-f]{40}' | head -1)
  # Errors when no recent run deployed that commit: roll back by hand (below).
  gh run list --workflow deploy-staging.yml -L 30 --json databaseId,headSha,conclusion,createdAt --jq "
    (map(.headSha) | index(\"${live:?no build-commit}\")) as \$i
    | if \$i == null then error(\"no recent run deployed ${live}\") else .[\$i+1:] end
    | map(select(.conclusion == \"success\" and .headSha != \"${live}\")) | first"
  gh run rerun <run-id> --job <go-live job id>   # job ids: gh run view <run-id> --json jobs
  ```

  If `go-live`'s log says "already serves" for both Workers, that run was the
  live one and nothing changed.

  A re-run uses the workflow file from that run's own commit. A run from
  before staged deploys promotes first and verifies after, and its restore
  summary names the versions live at its own upload. You can tell such a run
  because its `go-live` has no "Stage both versions at 0% of traffic" step:

  ```bash
  gh run view <run-id> --json jobs --jq '.jobs[] | select(.name == "go-live") | .steps[].name'
  ```

  For those runs, use the instant rollback below.

- **Production, through a release:** the Release workflow with
  `action: redeploy` and an earlier version (e.g. `1.4.2`). It rebuilds that
  tag, stages and checks it at 0%, then promotes it, without re-running CI — a
  rollback must not wait on, or be blocked by, today's checks against an old
  tree. It accepts any `vX.Y.Z` tag whose commit is on `master`, including one
  pushed by hand with no GitHub release behind it, but refuses one from before
  `env.production` existed in `wrangler.jsonc`, which deployed from the top
  level: roll back to one of those instantly, below. To see
  which release is live: `git tag --points-at <build-commit of https://gatezh.com/>`.
  A tag from before the api lost its hostname fails `go-live`'s wait, before
  anything is promoted: its www does not forward `/api/health`, and this
  workflow no longer passes the `ALLOWED_ORIGIN` its api requires. Roll back to
  one of those instantly, below.
- **Instantly, either environment:** the Rollback workflow re-points a Worker
  at a version Cloudflare already holds, with no rebuild and no checks:

  ```bash
  gh workflow run rollback.yml -f environment=production -f worker=www -f version_id=<id> -f reason="<why>"
  ```

  Find the version ID on the Worker's **Deployments** page (tagged with its
  release). Name it: an
  empty `version_id` picks the previous deployment's 100% version, which after
  a run that stopped with a version staged at 0% is the live one again.
  `worker=all` (no version ID) rolls back www, then api, so a new site never
  meets an old api. Across the release that moved the contact form to
  `/api/contact`, roll back both, www first: an older api lacks that path. A
  www from before that release posts to the retired `api.gatezh.com`, so its
  form fails. A version keeps the vars and secrets it was uploaded with,
  and bound resources are not rolled back. Cloudflare keeps
  the last 100 versions and may delete those older than 30 days. It runs only
  from `master` and waits for at most one `go-live` of that environment, never
  for CI; a deploy still in CI promotes after it, so cancel that run first if it
  must not ship. The next deploy replaces the rollback. Claude Code may not
  roll back locally (deny rules); it dispatches this workflow only when the
  owner names the rollback and its target, otherwise it proposes the command.

### Why release-anchored production

A release is a tag you can point at, and redeploying an existing tag is a
first-class action rather than a revert commit. **Immutable releases** are on
(Settings → General → Releases), so a published release's tag cannot be moved
or deleted, and a redeploy ships what was released. That holds only for
releases published after the setting was turned on: `v0.0.1` predates it and
is not immutable, so the guarantee starts with the next release.

Neither deploy workflow cancels a running deploy (`cancel-in-progress: false`):
a deploy cancelled while `go-live` promotes can leave `www` and `api` on different
commits (a cancel during `upload` changes nothing). GitHub keeps
one pending run per group and replaces it when a newer one arrives. Staging
relies on that: a pending run has not started any job, and the newer push
already contains its commit. Staging's group includes the ref: a dispatch from
another branch joins its group before the environment's branch policy refuses
its jobs, so in a shared group it could replace a waiting `master` deploy and
then deploy nothing. Release sets `concurrency.queue: max` instead, so
every dispatch runs in turn, because each one names a release or a tag on
purpose.

Only the Release workflow's tagging job holds a token that can write to the
repository; every job that runs `bun install`, the build or a deploy action has
read-only access, and no checkout keeps credentials on disk.

### Worker names

`services/www` deploys as `gatezh-com` and `services/api` as
`gatezh-com-email-worker`. Those names are historical. **Renaming them is a
cutover, not an edit** — a renamed Worker is a new Worker, the old one keeps
serving the custom domain until the domain is moved, and the contact form breaks
in between.

Each `wrangler.jsonc` names every deployed Worker in its own `env` block
(`staging`, `production`), and its top-level `name` is a local-only
placeholder (`gatezh-com-local`, `gatezh-com-email-worker-local`) that only
`wrangler dev` uses. So a wrangler command run without `--env` (a `secret
put`, a `rollback`, a `tail`) reaches no deployed Worker: always pass
`--env staging` or `--env production`.

| Surface | staging                                         | production                             |
| ------- | ----------------------------------------------- | -------------------------------------- |
| www     | `gatezh-com-staging` → `staging-www.gatezh.com` | `gatezh-com` → `gatezh.com`            |
| api     | `gatezh-com-email-worker-staging`, no hostname  | `gatezh-com-email-worker`, no hostname |

The api has no hostname of its own: www's `API` service binding forwards
`/api/contact` and `/api/health` to it (`assets.run_worker_first`), and the
deploy checks read its version at `<site>/api/health`. Its old hosts
(`api.gatezh.com`, `staging-api.gatezh.com`) were retired in 2026-12. Removing
a custom domain from `wrangler.jsonc` does not detach it (a deploy with no
routes never calls the domains API), so each is detached by hand once its
environment serves the change: Workers & Pages → the api Worker → **Settings**
→ **Domains & Routes** → remove.

No Worker answers on workers.dev or on per-version preview URLs.
`workers_dev` and `preview_urls` are set in each `wrangler.jsonc`, so every
release re-applies them; a dashboard toggle would not survive one. The flip
side: a rollback (`release.yml`, `action: redeploy`) to a tag older than the
release that turned a Worker's workers.dev off runs the old config's
`triggers deploy`, which turns it back on until the next release.

The flat `staging-api` / `staging-www` prefixes rather than nested
`api.staging` are deliberate: the Cloudflare universal certificate covers one
level of subdomain. Workers custom domains create their own DNS records on first
deploy — there is no DNS to add by hand.

## Configuration

**The GitHub Environment is the single source of truth.** Every deploy job runs
in the `staging` or `production` environment and reads its values from there.
Nothing deployed reads `hugo.yaml`'s `baseURL`; it is a local-development
default. Local development reads
the repo-root `.env.local` (copy `.env.example`).

> **This repository is public, and so are its Actions logs.** GitHub prints
> variable values in the logs; secret values are masked. Anything that should not
> be public — including email addresses — is a **secret**, never a variable.

### Variables

| Name                           | Used by                                           | staging                           | production                       |
| ------------------------------ | ------------------------------------------------- | --------------------------------- | -------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`        | every deploy (repository-level)                   | inherited                         | inherited                        |
| `HUGO_BASEURL`                 | Hugo build — canonical, sitemap, JSON-LD          | `https://staging-www.gatezh.com/` | `https://gatezh.com/`            |
| `HUGO_PARAMS_TURNSTILESITEKEY` | contact form widget                               | the staging widget's site key     | the production widget's site key |
| `HUGO_PARAMS_POSTHOGKEY`       | PostHog analytics — optional, see docs/posthog.md | — (never plumbed into staging)    | the PostHog project token        |
| `CLOUDFLARE_ZERO_CLIENT_ID`    | staging verify, only behind Access                | optional                          | —                                |

A deploy **fails** in `preflight`, before CI or anything else runs, without
`HUGO_BASEURL` (every URL would be localhost). Everything else is optional.
Without the repository variable `CLOUDFLARE_ACCOUNT_ID` (a fork, a fresh copy),
the staging workflow skips every job instead of failing; it must stay a
repository variable, because a job-level `if` cannot read an environment's.
The manual Release workflow has no such guard: it fails loudly.

### Secrets

| Name                            | Used by                                       | Notes                                                   |
| ------------------------------- | --------------------------------------------- | ------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`          | every deploy                                  | same token in both; see [below](#cloudflare-api-token)  |
| `RESEND_API_KEY`                | contact form                                  | one key for both, restricted to `notify.gatezh.com`     |
| `TO_EMAIL`                      | contact form — where submissions are sent     | a secret only to keep it out of the logs                |
| `FROM_EMAIL`                    | contact form — sender, on `notify.gatezh.com` | staging: use a distinct sender                          |
| `TURNSTILE_SECRET_KEY`          | bot gate — pair with the site key above       | separate widget per environment                         |
| `HUGO_PARAMS_POSTHOGAPIHOST`    | PostHog reverse proxy URL, production only    | a secret to keep it off blocklists; see docs/posthog.md |
| `CLOUDFLARE_ZERO_CLIENT_SECRET` | staging verify, only behind Access            | optional                                                |

The Worker degrades one feature at a time, and each deploy's `preflight`
(`.github/actions/check-deploy-config/check.sh`, tested by `check.test.sh` in
CI) reports what is missing:

- Contact form needs `RESEND_API_KEY` + `TO_EMAIL` + `FROM_EMAIL`. Without all
  three, `POST /api/contact` returns 503. A warning, not a failure.
- Bot gate needs `TURNSTILE_SECRET_KEY` + `HUGO_PARAMS_TURNSTILESITEKEY`. **Set
  both or neither**: half a bot gate either accepts submissions unverified or
  rejects every one, so the deploy fails. It also fails on one of Cloudflare's
  [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/),
  which pass or fail every visitor whatever they do. The check sees only
  whether the secret is set and whether it ends like a test key, never its
  value.
- Right after it, `.github/actions/check-turnstile-secret` (tested by
  `probe.test.sh` in CI) sends `TURNSTILE_SECRET_KEY` to siteverify with a
  made-up token and stops the deploy unless Cloudflare answers exactly
  `invalid-input-response`, the answer of a live secret: a dead or mistyped
  secret, a test key or no answer fails it, and a re-run settles a transient
  error. It cannot tell another widget's live secret from this one. The secret
  reaches it only through that step's `env:`, never as an argument. After
  rotating the secret in the Turnstile dashboard, set the new value in the
  GitHub environment within two hours, while the old one still works.

The rate limit is not configuration: `services/api/wrangler.jsonc` declares it
(5 `POST`s a minute per client IP, then 429), in both environments, and it is
on in every deploy.

Secrets go up with the code, in the same Worker version
(`wrangler versions upload --secrets-file`); a secret unset in GitHub is left
out of the file rather than uploaded empty. Each env's `secrets.required` in
`services/api/wrangler.jsonc` would fail the upload of a version that lacks a
listed secret; it lists none, because every secret above is optional. A deploy only ever **adds or replaces**
secrets: one GitHub does not hold is left alone on the Worker. So deleting a
GitHub secret does not remove it from the Worker — do that as well, in the
dashboard (no deploy credential is kept locally, see "Deploy policy"):
Workers & Pages → `gatezh-com-email-worker` (and `-staging`) → **Settings** →
**Variables and Secrets** → delete it.

## Cutover history

Production moved from push-to-deploy to tagged releases on 2026-10-03:
environments and variables configured, a staging Turnstile widget created, the
first staging deploy verified, the triggers flipped, and the zone's legacy
**CSP** Transform Rule removed so production serves the site's own policy (see
[CSP.md](CSP.md)). Production's Worker credentials were moved into the
`production` environment at the same time. After the first release
(`v0.0.1`), the untagged push-to-production workflow (`deploy.yml`) was
deleted; its post-deploy indexability checks moved into `release.yml`.

## Remaining: rename the Workers

**Rename the Workers** — the layout the other projects on this stack use.
Purely cosmetic: the api has no hostname, so only www's name shows. This Cloudflare account is
shared with other projects, so the names carry a `gatezh-` prefix rather than
the bare `www`/`api` a dedicated account can use.

CI cannot create a Worker (see "Upload, then promote"). Before each step, create
the new Worker in the dashboard under its exact name (**Workers & Pages →
Create**, any starter). The release then uploads into it, and the promote's
`triggers deploy` attaches the custom domain from `wrangler.jsonc`.

- **Each Worker — about a minute of downtime.** Change `env.production`'s
  `name` to `gatezh-api-production` (or `gatezh-www-production`), and www's
  `services` binding for the api with it (the deploy takes the override's
  Worker names from wrangler's upload output). A custom domain belongs to one Worker at a
  time, so for www detach `gatezh.com` from the old Worker immediately before
  the release, then delete the old Worker. Skip it if the names do not bother
  you.
- Give staging the matching names (`gatezh-api-staging`,
  `gatezh-www-staging`) in the same change, and delete the old staging
  Workers.

## Zone settings

Two settings no deploy can enforce. A release reports both on every run
(`deploy-workers.yml`'s production checks).

- **Always Use HTTPS** (SSL/TLS → Edge Certificates): on.
- **HSTS** (same page): on, 12 months, `includeSubDomains`, no preload.
  Browsers cache it for its whole `max-age`, so every subdomain, the comments
  tunnel included, must keep valid HTTPS for that long.

Also under SSL/TLS: the encryption mode should be **Full (strict)** and the
minimum TLS version **1.2**. Both are safe here — the Workers and the Remark42
tunnel do not use the zone's origin connection settings.

## Cloudflare API token

One **account-owned** token, `gatezh-github-actions`, meant to be stored as the
`CLOUDFLARE_API_TOKEN` secret in **both** GitHub Environments.

**Pending, owner step:** it is still a _repository_ secret (neither environment
holds it), which a workflow on any same-repo branch can read. GitHub never shows
a secret again, so roll the token (Account API Tokens → ⋯ → **Roll**: same
permissions, new value, the old one stops working), add the new value as in
step 6, then delete the repository secret. Step 7 is done. No workflow
changes: every job that reads it already names its environment.

An account token survives changes to individual members; a user token (My
Profile → API Tokens) stops working if that user is removed.

Only a **Super Administrator**, or a member with the **API Token Provisioning**
role, can create one — an Administrator gets _Unauthorized to access requested
resource_ at the last step. A token can only hold a subset of its creator's
permissions.

1. [Manage Account → **Account API Tokens**](https://dash.cloudflare.com/?to=/:account/api-tokens)
   → **Create Token** → **Create Custom Token**. Not the _Edit Cloudflare
   Workers_ template: it pre-fills **Workers Scripts**, now a legacy permission.
2. Name: `gatezh-github-actions`. This account hosts other projects, so the
   name says which one it serves.
3. **Policy 1** — scope **Entire Account**: **Workers → Admin**. Admin rather
   than Editor because per-Worker roles cannot apply to a Worker that does not
   exist yet, and the planned rename adds new Workers (created in the
   dashboard; CI then uploads to them).
4. **Policy 2** — scope **Specified Domains → `gatezh.com`**: **Workers Routes →
   Edit**, which attaches custom domains. No DNS permission is needed — the
   custom domain creates its own record.
5. Leave **Client IP Address Filtering** empty (GitHub runners' IPs change) and
   expiry at your rotation preference → **Continue to summary** → **Create
   Token**. Copy it now; it is not shown again.
6. Add it as the environment secret `CLOUDFLARE_API_TOKEN` in `staging` and
   `production`. Every job that deploys names its environment, so no workflow
   reads a repository-level token — delete that one. Revoke the token it held
   only if it is not the one you just stored (a rolled token is the same token).
7. Restrict both environments' **Deployment branches** to `master`. On a public
   repository GitHub enforces this on every plan, so a pushed branch cannot
   reach the token.

Two layers keep the token away from third-party npm code:

- **Step scope.** Within a job, the token is set only on the steps that call
  the Cloudflare API (the two `versions upload` steps, and `go-live`'s stage,
  promote and restore), never on the job or the workflow: `bun ci` runs
  third-party npm code, and a job-level `env` would hand it the token. A new
  step that calls the Cloudflare API gets its own token line. This is hygiene,
  not isolation: every step in a job shares the runner's filesystem, and
  `bunx wrangler` runs the copy in `node_modules`, so a dependency that
  rewrites wrangler there still reaches the token in a later step.
- **A build job of its own.** The Hugo build (Tailwind and Hugo's Node
  tooling) runs in `build`, which never references the token, and hands
  `services/www/public` to `upload` as an artifact; `upload` never rebuilds.
  So nothing the build ran or changed shares a runner with the token. It costs
  one more runner start-up per deploy, and the artifact is kept 3 days, long
  enough to re-run a failed upload.

What is left: `upload` and `go-live` still run `bun ci` to get wrangler, so
wrangler's own dependencies run beside the token. And `build` declares the
same GitHub Environment (for its variables), where the token is an
environment secret: GitHub documents that it scrubs secrets a workflow does
not reference, but not that a job's runner gets only the secrets that job
references.

**Blast radius.** Workers Admin at account scope reaches every Worker in this
shared account, not only this project's. Narrowing it to **Specified Workers**
with **Editor** is possible once every Worker the workflows deploy exists, but
the token would then fail at the planned rename, and Custom Domains do not yet
support per-Worker roles. Revisit after the rename.

Sources: [Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/),
[account-owned tokens](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/).

The account ID is the repository variable `CLOUDFLARE_ACCOUNT_ID`.

## Resend

The contact form sends from the subdomain `notify.gatezh.com`, never the apex.
`gatezh.com` hosts personal mail, and a subdomain keeps the reputation of
automated sending apart from it. The Remark42 comment notifications share the
subdomain.

- Verify `notify.gatezh.com` in Resend. Its DNS records sit in the gatezh.com
  Cloudflare zone, all DNS only: the DKIM `TXT resend._domainkey.notify`, and the
  `CNAME`s `rsend.notify` and `send.notify` that Resend lists. It needs no DMARC
  record of its own: the apex record, which DMARC Management manages, sets
  `sp=quarantine` for every subdomain, and none but this one sends mail.
- One **Sending access** API key, restricted to `notify.gatezh.com`, serves both
  environments. Rotating it means updating both.
- `FROM_EMAIL` is an address on `notify.gatezh.com`, with a different one for
  staging, so staging mail is easy to tell apart. `TO_EMAIL` stays on the apex: the subdomain has no MX.
- Change the key and `FROM_EMAIL` together. Both are uploaded with each
  deploy, and staging deploys on every push to `master`.

## Local development

```bash
cp .env.example .env.local   # ports, plus optional Turnstile test keys and Resend
bun install
bun run dev                  # www on WWW_PORT, api on API_PORT
```

The contact form posts same-origin to `/api/contact`, which only the site
Worker forwards (to the api, through its `API` service binding), so under
`hugo server` it cannot send. To send it locally, run `bun run dev:api` and,
in place of the www dev server, `bun --env-file=.env.local run --cwd services/www serve` (a build
served by `wrangler dev` on `WWW_PORT`; the two find each other through
wrangler's dev registry).

## Troubleshooting

### Contact form not working

1. `POST /api/contact` on the site: the api's JSON error means the path works;
   a 405 or the site's 404 page means `run_worker_first` or the `API` binding
   in `services/www/wrangler.jsonc` is wrong.
2. The deploy run's step summary — the feature table says which credential is
   missing.
3. Worker logs in the Cloudflare dashboard.

### Emails not sending

Check the Resend dashboard, that `FROM_EMAIL` is on `notify.gatezh.com`, that
the environment's API key may send from that domain, and the api Worker's logs
for Resend errors.

### Deploy fails with "HUGO_BASEURL not set"

The deploy's environment has no `HUGO_BASEURL`, so `preflight` stopped it (the
build would also refuse with "Set HUGO_BASEURL"). Add it — see the variables
table above.
