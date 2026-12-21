#!/usr/bin/env bash
# PreToolUse guard: refuses a commit, merge or tag, or a GitHub PR (merge and
# review included), issue or release write,
# whose message credits Claude. `attribution` in settings.json stops only what
# Claude Code adds itself, not a trailer Claude types. Checks the command text
# and the message files it passes; human co-authors pass. It reads command
# text, so it stops mistakes, not a bypass. Tests: guard-attribution.test.sh.
set -uo pipefail

input=$(cat)
cmd=$(jq -r '.tool_input.command // empty' <<<"$input") || exit 0
cwd=$(jq -r '.cwd // empty' <<<"$input") || exit 0

# Only at a command position, so the words inside a message or a grep pattern
# don't count.
pre='(^|[;&|(`]|[$][(])[[:space:]]*([A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+)*(command[[:space:]]+)?'
grep -qE "${pre}git([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+(commit|merge|tag)([[:space:]]|$)" <<<"$cmd" ||
  grep -qE "${pre}gh[[:space:]]+(pr[[:space:]]+(create|edit|comment|merge|review)|(issue|release)[[:space:]]+(create|edit|comment))([[:space:]]|$)" <<<"$cmd" ||
  exit 0

text=$cmd
while IFS= read -r path; do
  path=${path//\"/}
  path=${path//\'/}
  [ -n "$path" ] || continue
  case "$path" in
    /*) ;;
    *) path="${cwd:-.}/$path" ;;
  esac
  [ -f "$path" ] && text+=$'\n'$(cat -- "$path")
done < <(grep -oE -- '(-F|--file|--body-file|--notes-file)(=|[[:space:]]+)[^[:space:];&|)]+' <<<"$cmd" |
  sed -E 's/^(-F|--file|--body-file|--notes-file)(=|[[:space:]]+)//')

# `.*`, not `[^\n]*`: in a bracket expression `\n` is a backslash and an `n`.
if grep -qiE 'co-authored-by:.*(claude|anthropic)|generated with.*claude|noreply@anthropic\.com' <<<"$text"; then
  jq -nc '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny",
    permissionDecisionReason: "The message credits Claude, and this project turns attribution off in .claude/settings.json. Remove the Co-Authored-By or Generated-with line and run the command again."}}'
fi
exit 0
