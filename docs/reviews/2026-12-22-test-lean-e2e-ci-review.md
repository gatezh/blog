# Lean e2e and CI hygiene — review (branch test/lean-e2e-ci)

Reviewed the branch against `github/master`: four commits (one desktop Chromium e2e project plus isolated retries, root `bun test` ignores, oxlint unused-directive reporting, PR cache cleanup), against the convoy recipes they apply and the repo's rules. Checked against the installed Playwright 1.66.1, oxlint 1.98.0, Bun 1.5.0, actionlint 1.7.12.

## Review Round 1

### Summary

The change does what it says and nothing more. Every spec now runs once; the two behaviours the matrix guarded (phone menu, dark scheme) are either set inside the test or never depended on the OS scheme. No Important or Minor findings.

### Important

None.

### Minor

None.

### Nits

- `docs/deployment.md` gains one sentence for the new workflow; the workflow's own header comment already says why, so the sentence is the minimum.

### Native-first audit

| Custom piece                                                       | Built-in checked (where)                                                                                                                                          | Verdict           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Per-test `test.use({ viewport, isMobile, hasTouch })` for the menu | Playwright test-scoped options (`node_modules/.bun/playwright@1.66.1/.../types/test.d.ts`); no device descriptor, so no `defaultBrowserType` worker-fixture clash | **Keep**          |
| `retryStrategy: "isolated"`                                        | `TestConfig.retryStrategy?: "immediate"\|"deferred"\|"isolated"` at `types/test.d.ts:1845`                                                                        | **Keep** (native) |
| `pathIgnorePatterns` in root `bunfig.toml`                         | Bun `[test] pathIgnorePatterns`; the api's own script flag is unaffected                                                                                          | **Keep** (native) |
| `options.reportUnusedDisableDirectives`                            | oxlint config option (1.52+); probe file reported `Unused oxlint-disable directive` and exited 1; repo lint exits 0                                               | **Keep** (native) |
| `gh cache delete --all --ref` workflow                             | GitHub's documented cache cleanup; `--ref` limits the deletion to the closing PR                                                                                  | **Keep** (native) |

### Checked and correct

- `playwright test --list` exits 0: 216 tests in 6 files, projects `chromium` and `assets` only, no repeated test.
- No `project.name`, `devices[` in specs, and no `--project`, `desktop-*` or `mobile-*` left in workflows, scripts or docs.
- The width sweep (`page-width.spec.ts`) kept its scrollbar launch option; the skip that existed for mobile emulation and non-Chromium is gone because neither can occur now.
- Theme-switcher tests assert `color-scheme: light dark` and explicit choices, so they never relied on the old dark-OS projects; the Remark42 test calls `emulateMedia` itself.
- The cleanup workflow: `permissions: {}` at the top, `actions: write` on the job only, no checkout, the PR number comes from `env:` and no `run:` contains `${{`. `actionlint` and `shellcheck` pass.
- The new workflow file is in `deploy-staging.yml`'s `paths-ignore`, so merging it does not deploy staging.
- Root `bun test`: 57 pass, 0 fail, only `services/api/tests/contact.test.ts` is collected; the Playwright and workerd lanes are skipped.
- Typecheck of `services/www` (including `tests`) passes; `bun run lint` and `format:check` pass.
- Not run locally: the full e2e run. `wrangler dev` for the api did not become ready within 60 s in this container (the same webServer step, untouched by this change); CI is the gate.
