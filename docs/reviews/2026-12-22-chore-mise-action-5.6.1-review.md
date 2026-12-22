# mise-action v5.6.1 — review (branch chore/mise-action-5.6.1)

Reviewed: `chore/mise-action-5.6.1` against `master`, which moves both `jdx/mise-action`
pins (`.github/actions/setup/action.yml`, `.github/workflows/audit.yml`) from v5.2.3
(`82a612c`) to v5.6.1 (`ea69a56`). No plan; reviewed against the commit message and
Dependabot's #144, which bumps only the setup action. Checked against the v5.6.1
`action.yml` at that SHA and the v5.3.0 to v5.6.1 release notes.

## Review Round 1

### Summary

Clean. The SHA is the `v5.6.1` tag's commit, both inputs the repo passes
(`minimum_release_age`, `install_args`) are unchanged, and the runtime stays `node24`.
No Important or Minor findings.

### Important

None.

### Minor

None.

### Nits

- v5.6.2 (2026-12-16) exists but is inside `dependabot.yml`'s 7-day cooldown; the next
  weekly Dependabot run proposes it. Leave it to Dependabot.

### Native-first audit

| Custom piece | Built-in checked (where) | Verdict |
| ------------ | ------------------------ | ------- |
| None added   | n/a                      | n/a     |

### Upgrade opportunities

- v5.5.0 `min_version`: lets a mise fix through the 7-day gate without lowering it.
  Not needed today.
- v5.6.0 `cache_tasks` (experimental): no `mise run` tasks here, so nothing to cache.
- v5.6.0 also adds `cache_max_age_days` (default 30): the mise cache now rebuilds at
  least monthly with no input set. Harmless, slightly fresher tools cache.

### Checked and correct

- Tag `v5.6.1` resolves to `ea69a564b0fc6275e517b0f8e00bb1c5cb3cbedd`
  (`gh api repos/jdx/mise-action/git/ref/tags/v5.6.1`); release published 2026-12-14,
  past the 7-day cooldown.
- Breaking change in v5.6.1 is GitHub Enterprise Server only; on github.com
  `github_token` still defaults to `github.token`.
- Both pins now match, so audit.yml and the setup action keep the same mise and
  release-age gate, as audit.yml's comment says they do.
- Security: SHA-pinned, no new inputs, no token persisted (`persist_github_token`
  default false).
