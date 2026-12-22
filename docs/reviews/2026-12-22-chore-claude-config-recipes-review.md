# Claude config recipes — review (PR #205)

Reviewed `chore/claude-config-recipes` against `master`: six convoy recipes applied to `.claude/CLAUDE.md`, `.claude/settings.json`, a new `.claude/hooks/run-gate.ts` with its test (run from `check:extra`) and one sandbox README line. Checked against the recipe texts and the same gate as it runs in gatezh/vysotska.com (PR #62).

## Review Round 1

### Summary

Config and docs only, no site or Worker code. Each recipe's Apply was followed and adapted: no D1 ask rules (the repo has no D1 binding), no test-layer wording the repo lacks. No Important or Minor findings.

### Important

None.

### Minor

None.

### Nits

- "Pre-Completion Checks" still says to run `bun run check` before finishing, which repeats the lint, format and typecheck the commit hook runs. It stays correct: `check` also builds and runs the hook tests, which the hook does not.

### Native-first audit

| Custom piece              | Built-in checked (where)                                                         | Verdict                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `run-gate.ts` commit gate | Claude Code `if` prefilter and a git `pre-commit` hook (recipe's "known limits") | **Keep**: the git hook cannot see `-n`, and the recipe records why the Claude hook stays |
| Ask rules for `cf` writes | Permission `ask` rules (Claude Code permissions docs)                            | **Keep**: native                                                                         |
| Allowlist `Edit` deny     | Permission `deny` rule, root-anchored `/`                                        | **Keep**: native                                                                         |

### Checked and correct

- `settings.json` stays valid JSON; the gate entry has `timeout` 180, `if` `Bash(*git*)` and no `onFailure`; no allow or deny rule was loosened.
- `bun test ./.claude/hooks/run-gate.test.ts` (98 pass), `bun run lint`, `bun run format:check` and `bun run typecheck` pass locally; CI (Lint including `check:extra`, Test (Browser)) is green.
- CLAUDE.md sections hold the recipes' clauses and point to existing headings ("Git Guards"); the file is well under 200 lines.
