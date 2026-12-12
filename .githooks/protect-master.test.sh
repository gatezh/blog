#!/usr/bin/env bash
# Real pushes to a local bare repo with .githooks enabled. Needs bash and git.
# Exits non-zero if any case fails (CI runs it).
set -uo pipefail

hooks="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t

# The remote starts on a neutral branch: git itself refuses to delete the branch a
# bare repo's HEAD names (receive.denyDeleteCurrent), which would pass a delete case
# with no hook.
git init -q --bare -b trunk "$tmp/remote.git"
git init -q -b feat/x "$tmp/repo"
cd "$tmp/repo" || exit 1
git commit -q --allow-empty -m one
git remote add origin "$tmp/remote.git"
git push -q --no-verify origin HEAD:master HEAD:main
# git skips pre-push when there is nothing to send, so every push below has a new commit.
git commit -q --allow-empty -m two
git branch master
git config core.hooksPath "$hooks"
printf 'git push origin HEAD:master\n' >"$tmp/release.sh"

pass=0
fail=0
t() {
  local label="$1" expect="$2" cmd="$3" got r
  if bash -c "$cmd" >/dev/null 2>&1; then got=allow; else got=deny; fi
  if [ "$got" = "$expect" ]; then pass=$((pass + 1)); r=PASS; else fail=$((fail + 1)); r=FAIL; fi
  printf '%-5s %-5s %s\n' "$r" "$got" "$label"
}

echo "== feature branches (allow)"
t "push the current feature branch" allow "git push origin feat/x"
t "push HEAD to another feature branch" allow "git push origin HEAD:feat/y"
t "branch whose name starts with master" allow "git push origin HEAD:master-notes"
t "force-with-lease to a feature branch" allow "git push --force-with-lease origin HEAD:feat/y"
t "delete a feature branch" allow "git push origin --delete feat/y"

echo "== protected branches (deny)"
t "HEAD:master" deny "git push origin HEAD:master"
t "HEAD:main" deny "git push origin HEAD:main"
t "feat/x:master" deny "git push origin feat/x:master"
t "local master" deny "git push origin master"
t "force +HEAD:master" deny "git push -f origin +HEAD:master"
t "delete with :master" deny "git push origin :master"
t "delete with --delete main" deny "git push origin --delete main"
t "--all" deny "git push --all origin"
t "feature branch plus master" deny "git push origin feat/x HEAD:master"

echo "== forms a command-text check misses (deny)"
# shellcheck disable=SC2016  # t's bash -c expands these
t "shell function wrapper" deny 'G() { command git -c safe.directory="*" "$@"; }; G push origin HEAD:master'
# shellcheck disable=SC2016
t "git in a variable" deny 'g=git; $g push origin HEAD:master'
t "release script" deny "bash $tmp/release.sh"
t "git -C from elsewhere" deny "cd / && git -C $tmp/repo push origin HEAD:master"

echo "== what skips the hook (a Claude Code deny rule refuses --no-verify and its abbreviations)"
t "--no-verify" allow "git push --no-verify origin HEAD:master"
t "--no-verif" allow "git push --no-verif origin HEAD:main"
t "core.hooksPath override" allow "git -c core.hooksPath=/dev/null push -f origin HEAD~1:master"

echo "$pass passed, $fail failed"
exit $((fail > 0))
