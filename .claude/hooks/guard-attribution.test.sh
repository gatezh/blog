#!/usr/bin/env bash
# Test cases for guard-attribution.sh. Needs bash, grep and jq. Exits non-zero
# if any case fails (`bun run check` runs it).
H="$(cd "$(dirname "$0")" && pwd)/guard-attribution.sh"
pass=0 fail=0
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

credit="Co-Authored-By: Claude Opus <noreply@anthropic.com>"
human="Co-Authored-By: Jane Doe <jane@example.com>"
printf 'fix: a thing\n\n%s\n' "$credit" >"$tmp/credited.txt"
printf 'fix: a thing\n\n%s\n' "$human" >"$tmp/clean.txt"

t() {
  local label="$1" expect="$2" out got r
  out=$(jq -cn --arg c "$3" --arg d "$tmp" '{tool_name: "Bash", cwd: $d, tool_input: {command: $c}}' | bash "$H")
  got=$(jq -r '.hookSpecificOutput.permissionDecision // empty' <<<"$out" 2>/dev/null)
  got=${got:-allow}
  if [ "$got" = "$expect" ]; then pass=$((pass + 1)) r=PASS; else fail=$((fail + 1)) r=FAIL; fi
  printf "%-5s %-5s %s\n" "$r" "$got" "$label"
}

echo "== allow"
t "plain commit" allow "git commit -m 'fix: a thing'"
t "human co-author" allow "git commit -m 'fix: a thing' -m '$human'"
t "clean message file, relative" allow "git commit -F clean.txt"
t "missing message file" allow "git commit -F nowhere.txt"
t "git log --grep for the trailer" allow "git log --grep='$credit'"
t "echo of the trailer" allow "echo '$credit'"
t "not a guarded gh command" allow "gh pr view 7 --json body"
t "plain gh pr merge" allow "gh pr merge 7 --merge"
t "git merge-base is not git merge" allow "git merge-base HEAD master"
t "git tag -l" allow "git tag -l"

echo "== deny"
t "inline -m" deny "git commit -m 'fix: a thing' -m '$credit'"
t "heredoc" deny "git commit -F - <<'EOF'
fix: a thing

$credit
EOF"
t "lowercase" deny "git commit -m 'fix' -m 'co-authored-by: claude <noreply@anthropic.com>'"
t "Generated with Claude Code in a PR body" deny "gh pr create --title x --body 'Generated with Claude Code'"
t "-F file, relative" deny "git commit -F credited.txt"
t "--file= file, absolute" deny "git commit --file=$tmp/credited.txt"
t "--body-file, quoted" deny "gh pr create --title x --body-file \"credited.txt\""
t "--notes-file" deny "gh release create v1.0.0 --notes-file $tmp/credited.txt"
t "gh pr comment" deny "gh pr comment 7 --body '$credit'"
t "chained after git add" deny "git add a.txt && git commit -m 'x' -m '$credit'"
t "git -c key=value commit" deny "git -c user.name=x commit -m 'x' -m '$credit'"
t "command git commit" deny "command git commit -m 'x' -m '$credit'"
t "gh pr merge --body" deny "gh pr merge 7 --merge --body '$credit'"
t "gh pr review --body-file" deny "gh pr review 7 --approve --body-file credited.txt"
t "git merge -m" deny "git merge feature -m 'x' -m '$credit'"
t "git tag -F" deny "git tag -a v1 -F credited.txt"
t "anthropic after an n" deny "git commit -m 'x' -m 'Co-Authored-By: Sonnet 4.5 (Anthropic)'"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
