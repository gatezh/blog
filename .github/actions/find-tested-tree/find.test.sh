#!/usr/bin/env bash
# Tests for find.sh (`bun run check`). A fake `gh` on PATH serves JSON fixtures through
# the real jq, so the real --jq filters are what is tested. Exits non-zero if any case fails.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
fails=0
indent() { while IFS= read -r line; do echo "    ${line}"; done <<< "$1"; }

REPO_ID=100
TREE=abcdef1234567890
URL=https://github.com/o/r/actions/runs

bin=$(mktemp -d)
trap 'rm -rf "${bin}"' EXIT
cat > "${bin}/gh" << 'EOF'
#!/usr/bin/env bash
# gh api <path> --jq <expr>: a missing fixture is an API error.
file="${FIXTURES}/$(printf '%s' "$2" | tr '/?&=' '____').json"
[ -f "${file}" ] || { echo "gh: HTTP 404" >&2; exit 1; }
jq -r "$4" "${file}"
EOF
chmod +x "${bin}/gh"

fixtures=""
fixture() { printf '%s' "$2" > "${fixtures}/$(printf '%s' "$1" | tr '/?&=' '____').json"; }
commit() { fixture "repos/o/r/git/commits/c0ffee" "{\"tree\":{\"sha\":\"${TREE}\"}}"; }
# markers <workflow_run.id[:expired]>...
markers() {
  local items="" id expired
  for m in "$@"; do
    id=${m%%:*}
    expired=false
    [ "${m}" != "${id}" ] && expired=true
    items+="${items:+,}{\"expired\":${expired},\"workflow_run\":{\"id\":${id}}}"
  done
  fixture "repos/o/r/actions/artifacts?name=tested-tree-${TREE}&per_page=100" "{\"artifacts\":[${items}]}"
}
# ci_run <id> <conclusion> <event> <path> <head repo id>
ci_run() {
  fixture "repos/o/r/actions/runs/$1" "{\"conclusion\":\"$2\",\"event\":\"$3\",\"path\":\"$4\",\"head_repository\":{\"id\":$5},\"repository\":{\"id\":${REPO_ID}},\"html_url\":\"${URL}/$1\"}"
}
pr_run() { ci_run "$1" success pull_request .github/workflows/ci.yml "${REPO_ID}"; }

# check <name> <expected run output, or empty> <expected output substring>
check() {
  local name=$1 want_run=$2 want_out=$3 output out got code
  output=$(mktemp -p "${bin}")
  out=$(env -i PATH="${bin}:${PATH}" FIXTURES="${fixtures}" GITHUB_OUTPUT="${output}" \
    REPO=o/r COMMIT=c0ffee bash "${here}/find.sh" 2>&1)
  code=$?
  got=$(sed -n 's/^run=//p' "${output}")
  if [ "${code}" != 0 ] || [ "${got}" != "${want_run}" ] || [[ "${out}" != *"${want_out}"* ]]; then
    echo "FAIL ${name}: exit ${code}, run '${got}' (want '${want_run}'), output missing '${want_out}':"
    indent "${out}"
    fails=$((fails + 1))
  else
    echo "ok   ${name}"
  fi
}

# Each case gets fresh fixtures.
new_case() { fixtures=$(mktemp -d -p "${bin}"); }

new_case; commit; markers 1; pr_run 1
check "a passing same-repo PR run" "${URL}/1" "Skipping CI: tree abcdef1 passed"

new_case; commit; markers
check "no marker" "" "No passing pull request run tested tree abcdef1"

new_case; commit; markers 1; ci_run 1 failure pull_request .github/workflows/ci.yml "${REPO_ID}"
check "the run failed" "" "running CI"

new_case; commit; markers 1; ci_run 1 success pull_request .github/workflows/ci.yml 999
check "a fork's run" "" "running CI"

new_case; commit; markers 1; ci_run 1 success push .github/workflows/deploy-staging.yml "${REPO_ID}"
check "another workflow's run" "" "running CI"

new_case; commit; markers 1:expired; pr_run 1
check "an expired marker" "" "running CI"

new_case; commit; markers 1 2; ci_run 1 success pull_request .github/workflows/ci.yml 999; pr_run 2
check "a fork's marker, then a good one" "${URL}/2" "Skipping CI"

new_case; commit; markers 1 2; pr_run 2
check "one run unreadable, then a good one" "${URL}/2" "Skipping CI"

new_case; markers 1; pr_run 1
check "the commit can't be read" "" "Could not read the tree of c0ffee"

new_case; commit; pr_run 1
check "the markers can't be listed" "" "Could not list the tested-tree markers"

[ "${fails}" = 0 ] || { echo "${fails} failed"; exit 1; }
