# Monthly outdated-packages issue — review (PR #175)

Reviewed: `ci/monthly-outdated-issue`, rebuilt on `master` (after #202, #207, #211,
#212), against #106 and the PR description. Installed: Bun 1.5.0 (`bun outdated`),
`gh` on `ubuntu-24.04`, mise-action v5.2.3 via `.github/actions/setup`.

## Review Round 1

### Summary

The workflow does what #106 asks and upgrades nothing. The rebuild fixed the one real
defect of the original: Bun 1.5's `bun outdated` lists packages that have no newer gated
release, so the original "any table row" test would have kept the issue open forever.
No Important or Minor findings left.

### Important

None.

### Minor

None.

### Nits

- A `Latest` cell that is not a version (none seen in Bun 1.5's output) makes
  `Bun.semver.order` throw `Invalid SemVer` (probed), so the run fails and notifies
  instead of reporting wrongly. Acceptable for a monthly report.

### Native-first audit

| Custom piece                    | Built-in checked (where)                                                                                                                                                | Verdict                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Row filter (`bun -e`, 10 lines) | `bun outdated --help` (1.5.0): no `--json`, no "only upgradable" flag. Probe: the table lists `hono 5.0.3 → 5.0.3 *` and `wrangler 4.176.0 → 4.173.1 *` beside `resend` | **Keep**: without it the issue lists non-upgrades and never closes. Probed on today's lockfile: only `resend 6.18.0 → 6.45.0` survives |
| Find-or-create issue in shell   | Dependabot has no Bun security or report mode here by design (`dependabot.yml`); no first-party "outdated report" action                                                | **Keep**: `gh` with the job token, no third-party action next to `issues: write`                                                       |
| Own keepalive job (original PR) | upstream.yml's keepalive already re-enables audit.yml                                                                                                                   | **Replaced**: one line in upstream.yml instead of a second job                                                                         |

### Checked and correct

- `defaults.run.shell: bash` gives `-eo pipefail`, so a failed `bun outdated` fails the
  step instead of producing an empty table that would close the issue.
- `tools: bun` installs Bun only, as audit.yml does; Hugo is not needed.
- Permissions: `contents: read`, `issues: write` on the job, `{}` at the top.
- The `dependencies` label exists (`gh label list`), so `--label` on create does not fail.
- The body's pointer to bunfig.toml for the security bypass is accurate (lines 17-19).
- actionlint and shellcheck pass; the one `SC2016` disable is the JavaScript in single
  quotes.
- `.claude/rules/project-structure.md` now lists `outdated.yml`, and the missing
  `upstream.yml` and `cleanup-pr-caches.yml`.
