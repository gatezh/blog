#!/usr/bin/env bash
# Finds a passing pull request run of ci.yml that tested COMMIT's tree (ci.yml uploads
# a tested-tree-<tree> marker) and writes its URL as `run` to $GITHUB_OUTPUT. Writes
# nothing when there is none or a lookup fails: the caller then runs CI. A guess never
# skips it, and an API hiccup never fails a deploy. No -e: every failure is handled.
set -uo pipefail
: "${REPO:?}" "${COMMIT:?}" "${GITHUB_OUTPUT:?}"
summary=${GITHUB_STEP_SUMMARY:-/dev/null}

run_ci() {
  echo "$1; running CI." | tee -a "${summary}"
  exit 0
}

if ! tree=$(gh api "repos/${REPO}/git/commits/${COMMIT}" --jq .tree.sha) || [ -z "${tree}" ]; then
  run_ci "Could not read the tree of ${COMMIT::7}"
fi
if ! ids=$(gh api "repos/${REPO}/actions/artifacts?name=tested-tree-${tree}&per_page=100" \
  --jq '.artifacts[] | select(.expired | not) | .workflow_run.id // empty'); then
  run_ci "Could not list the tested-tree markers"
fi

for id in ${ids}; do
  # Same-repo branches only: a fork's pull request runs the fork's ci.yml, which can
  # upload a marker for any tree. Writers can push to master anyway.
  run=$(gh api "repos/${REPO}/actions/runs/${id}" \
    --jq 'select(.conclusion == "success" and .event == "pull_request" and .path == ".github/workflows/ci.yml" and .head_repository.id == .repository.id) | .html_url') || continue
  if [ -n "${run}" ]; then
    echo "::notice::Skipping CI: tree ${tree::7} passed in ${run}"
    echo "CI skipped: this tree (\`${tree::7}\`) already passed in [its pull request run](${run})." >> "${summary}"
    echo "run=${run}" >> "${GITHUB_OUTPUT}"
    exit 0
  fi
done
run_ci "No passing pull request run tested tree ${tree::7}"
