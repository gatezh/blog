#!/usr/bin/env bash
# Refuses a push that updates or deletes master or main. A push to master deploys
# staging and skips review. There is no server-side guard (no branch ruleset):
# this hook and the Claude Code deny rules are the only ones.
# git passes one "<local ref> <local sha> <remote ref> <remote sha>" line per ref
# pushed on stdin, so every way of typing the push is covered.
# Tests: protect-master.test.sh (run by `bun run check`).
set -uo pipefail

while read -r _ _ remote_ref _; do
  case "$remote_ref" in
    refs/heads/master | refs/heads/main)
      echo "Refused: pushing to ${remote_ref#refs/heads/} deploys staging and skips review. Push a feature branch and open a PR." >&2
      exit 1
      ;;
  esac
done
exit 0
