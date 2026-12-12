#!/usr/bin/env bash
# Stop hook: a session doesn't end while a PR it pushed conflicts with its base, fails CI,
# or has CI running that nothing watches. Tested by require-green-pr.test.sh.
# stop_hook_active is ignored: it stays true for the whole continuation; seen marks stop loops.
set -uo pipefail

input=$(cat)
cwd=$(jq -r '.cwd // empty' <<<"$input")
transcript=$(jq -r '.transcript_path // empty' <<<"$input")
session=$(jq -r '.session_id // "unknown"' <<<"$input")
state=$(jq -r '.scratchpad_dir // empty' <<<"$input")
tasks=$(jq -c '[.background_tasks[]? | select(.status == "running" or .status == "pending") | .command // ""]' <<<"$input")
state=${state:-${TMPDIR:-/tmp}/claude-$session}/pr-state-seen
settle=${PR_STATE_SETTLE_SECONDS:-45}

# The checkout can belong to another uid in a container; -c adds to GIT_CONFIG_* instead of hiding it.
git() { command git -c safe.directory='*' "$@"; }
# GNU timeout isn't on stock macOS; without it the hook's own timeout is the limit.
limit() { if command -v timeout >/dev/null 2>&1; then timeout 10 "$@"; else "$@"; fi; }

dir=$cwd
git -C "${dir:-.}" rev-parse --git-dir >/dev/null 2>&1 || dir=${CLAUDE_PROJECT_DIR:-}
[ -n "$dir" ] && git -C "$dir" rev-parse --git-dir >/dev/null 2>&1 || exit 0
[ -f "$transcript" ] || exit 0

# Every worktree and session shares the remote-tracking reflogs, so a push counts only if it
# happened during one of this session's own Bash calls that push; gh stack never says "push".
windows=$(cat "$transcript" "${transcript%.jsonl}"/subagents/*.jsonl 2>/dev/null | jq -Rrn '
  [inputs | fromjson? | select(.type == "assistant" or .type == "user")
   | (.timestamp // empty | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) as $t
   | .message.content[]? | objects
   | if .type == "tool_use" and .name == "Bash" and (.input.command // "" | test("push|gh stack (submit|sync|link)")) then {id, start: $t}
     elif .type == "tool_result" then {id: .tool_use_id, end: $t} else empty end]
  | group_by(.id)[] | add | select(.start and .end) | "\(.start - 2) \(.end + 2)"')
[ -n "$windows" ] || exit 0
ours() {
  local start end
  while read -r start end; do [ "$1" -ge "$start" ] && [ "$1" -le "$end" ] && return 0; done <<<"$windows"
  return 1
}

problems=() marks=()
seen() { grep -qxF "$1" "$state" 2>/dev/null; }
# Each PR head and state blocks once, so a failure Claude can't fix doesn't trap it.
flag() { seen "$1" || { marks+=("$1"); problems+=("$2"); }; }
watched() {
  jq -e --arg n "$n" 'any(.[]; test("gh .*(pr checks.*(^|[^0-9])\($n)([^0-9]|$)|run watch)"))' <<<"$tasks" >/dev/null
}

# fd 3, so nothing in the loop reads the list; no mapfile, for bash 3.2.
while IFS= read -r ref <&3; do
  [ "$SECONDS" -lt 60 ] || break # The hook's timeout is 90s.
  pushed=$(git -C "$dir" log -g --date=unix --format='%gd %gs' "$ref" -- 2>/dev/null |
    sed -nE 's/.*@\{([0-9]+)\} update by push$/\1/p' | head -n 1)
  [ -n "$pushed" ] || continue
  ours "$pushed" || continue
  rest=${ref#refs/remotes/}
  remote=${rest%%/*} branch=${rest#*/}
  [[ "$branch" =~ ^(master|main|HEAD)$ ]] && continue
  slug=$(git -C "$dir" remote get-url "$remote" 2>/dev/null | sed -nE 's#^.*github\.com[:/]([^/]+/[^/]+)$#\1#p')
  slug=${slug%.git}
  [[ "$slug" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || continue

  # Any gh failure (offline, logged out, slow) ends the checks and allows the stop.
  for try in 1 2 3; do
    pr=$(limit gh pr list -R "$slug" --head "$branch" --state open \
      --json number,headRefOid,mergeable --jq '.[0] // empty' 2>/dev/null) || break 2
    [ "$(jq -r '.mergeable // empty' <<<"$pr")" = UNKNOWN ] && [ "$try" -lt 3 ] || break
    sleep 3 # GitHub computes mergeability lazily after a push.
  done
  [ -n "$pr" ] || continue
  n=$(jq -r .number <<<"$pr")
  key="$slug#$n@$(jq -r .headRefOid <<<"$pr")"

  if [ "$(jq -r .mergeable <<<"$pr")" = CONFLICTING ]; then
    flag "$key conflict" "PR #$n ($branch) has merge conflicts with its base branch, so CI doesn't run on it. To fix: merge or rebase onto the base, resolve, run the checks and push."
    continue
  fi
  seen "$key pass" && continue

  checks=$(limit gh pr checks "$n" -R "$slug" --json name,bucket,link 2>&1)
  if [[ "$checks" == "no checks reported"* ]]; then
    if [ $(($(date +%s) - pushed)) -lt "$settle" ]; then
      watched || flag "$key no checks" "CI hasn't reported checks on PR #$n ($branch) yet. To be woken when it does: run \`sleep 30; gh pr checks $n -R $slug --watch --fail-fast\` as a background command, then end the turn."
    else
      marks+=("$key pass") # CI skipped this PR (docs-only paths).
    fi
    continue
  fi
  jq -e 'type == "array"' <<<"$checks" >/dev/null 2>&1 || break

  # Check names and links come from workflows and GitHub Apps; keep them plain.
  failed=$(jq -r '[.[] | select(.bucket == "fail" or .bucket == "cancel")
    | (.name | gsub("[^A-Za-z0-9 _./:()-]"; "") | .[:80])
      + (if (.link // "" | test("^https://github\\.com/[A-Za-z0-9_./?=&#%-]+$")) then " (\(.link))" else "" end)]
    | join(", ")' <<<"$checks")
  pending=$(jq '[.[] | select(.bucket == "pending")] | length' <<<"$checks")
  if [ -n "$failed" ]; then
    flag "$key fail" "CI failed on PR #$n ($branch): $failed. To fix: read the failure with \`gh run view <run-id> --log-failed\`, fix it, run the checks locally and push."
  elif [ "$pending" -gt 0 ]; then
    watched || flag "$key pending" "CI is still running on PR #$n ($branch) and nothing is watching it. To be woken when it finishes: run \`gh pr checks $n -R $slug --watch --fail-fast\` as a background command, then end the turn."
  else
    marks+=("$key pass")
  fi
done 3< <(git -C "$dir" for-each-ref --format='%(refname)' refs/remotes)

if [ ${#marks[@]} -gt 0 ]; then
  # Fail open: without the marks, every stop would block again.
  { mkdir -p "${state%/*}" && printf '%s\n' "${marks[@]}" >>"$state"; } 2>/dev/null || exit 0
fi
[ ${#problems[@]} -gt 0 ] || exit 0
reason=$(printf '%s\n' "${problems[@]}")
jq -nc --arg r "$reason" '{hookSpecificOutput: {hookEventName: "Stop", additionalContext: $r}}'
