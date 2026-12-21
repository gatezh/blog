# Toolchain upgrade: Bun 1.5.0 and TypeScript 7.1.2 — review (PR #198)

Branch `chore/deps-2026-12-ts-7-1` against `master`, reviewed against the PR description and
commit messages (no plan document). Installed versions every finding was checked against:
Bun 1.5.0 (bundled TypeScript 7.1.2), typescript 7.1.2, wrangler 4.176.0 (workerd
1.20261216.1, miniflare 5.20261216.0, workers-types 5.20261216.1), @cloudflare/vitest-plugin
1.13.0, vitest 5.1.2, oxlint 1.98.0, oxfmt 0.83.0, @playwright/test 1.66.1, tailwindcss 4.3.5,
tinypool 2.2.0 (through oxfmt).

## Review Round 1

### Summary

The upgrade is clean: every pinned tool resolves to its target including the platform
binaries (`bunx tsc --version` 7.1.2, oxlint 1.98.0, oxfmt 0.83.0, linux-x64 and linux-arm64
bindings in `bun.lock`), the one Bun 1.5 type change is fixed at its source, and CI is green
(Lint 46 s, Test (Browser) 2 min 14 s). No Important or Minor findings.

### Important

None.

### Minor

None.

### Nits

None.

### Native-first audit

| Custom piece                                          | Built-in checked (where)                                                       | Verdict                                                                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun check -i` on each `typecheck` call               | tsconfig `incremental` (`bun check --help`: "Any compiler option, as for tsc") | **Keep**: the flag keeps the cache to `bun check`; in tsconfig it would also change what the editor's TypeScript does                         |
| Separate `bun check -p` per tsconfig (www: 3, api: 2) | Project references with `bun check -b` (`bun check --help`)                    | **Keep**: references need `composite` in each child tsconfig and the API check must run after `wrangler types`; three short calls are simpler |
| `code: number \| null` in the go-live harness         | `Bun.spawnSync().exitCode` type in bun-types 1.5.0                             | **Keep**: mirrors the platform type; `not.toBe(0)` still fails a signal-killed run                                                            |
| Blocking CI audit without `--prod`                    | `bun audit` levels and `--prod` (Bun 1.5.0)                                    | **Keep**: all-package audit at `high` is clean (312 packages) and matches `audit.yml`                                                         |

### Upgrade opportunities

- oxlint 1.94 dropped the experimental label from type-aware linting (`typeCheck`). It needs
  the `oxlint-tsgolint` package, a new dependency, so it is the owner's call, not part of a
  version bump.
- oxlint 1.93 `--fix` removes unused `oxlint-disable` directives: covered by the
  `oxlint-unused-disable-directives` recipe in the next PR.

### Checked and correct

- Release-age gate: the exclusion list covers every gated package and binary; `bunfig.toml`
  is unchanged.
- `mise.lock`: Bun 1.5.0 entries for linux-x64 (glibc, baseline, musl) and linux-arm64 with
  sha256; CI installed it with `--locked`.
- Breaking changes: Bun 1.5 (`.rejects` needs `await`, `mock.module()` not hoisted: no use),
  oxlint 1.76-1.98 and oxfmt 0.61-0.83 release notes (plugin AST changes, `--no-ignore`, native
  Markdown/YAML/TOML/HTML formatters: format check passes after the two reformats), Playwright
  1.62-1.66 (cookie paths, accessible names: 592 E2E pass), wrangler 4.174-4.176
  (`version-upload` output entry and `deployments status` still in the 4.176.0 dist).
- `*.tsbuildinfo` was already gitignored, and oxfmt and oxlint skip it; the incremental run
  still caught a deliberately broken type.
- Comments: the `www` compatibility-date note names the new workerd; the `ci.yml` and
  `audit.yml` audit comments agree with each other.
- Security: no runtime code change beyond formatting; the audit now blocks on dev-tool
  advisories too.
