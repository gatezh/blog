#!/usr/bin/env bash
# Table test for check.sh. Needs only bash. Exits non-zero if any case fails
# (`bun run check` runs it).
set -uo pipefail

S="$(cd "$(dirname "$0")" && pwd)/check.sh"

# A configuration that passes. Made-up values, no real keys.
good=(
  ENVIRONMENT=test
  HUGO_BASEURL=https://www.example.test/
  HUGO_PARAMS_TURNSTILESITEKEY=0x4AAAAAAAExampleSiteKey
  HAS_RESEND_API_KEY=true
  HAS_TO_EMAIL=true
  HAS_FROM_EMAIL=true
  HAS_TURNSTILE_SECRET_KEY=true
  TURNSTILE_SECRET_IS_TEST_KEY=false
)

pass=0
fail=0
# t LABEL pass|fail FRAGMENT [NAME=VALUE ...]: the overrides go after `good`,
# so they win. `env -i` keeps the runner's own variables out.
t() {
  local label="$1" expect="$2" fragment="$3" out got r
  shift 3
  if out=$(env -i PATH="$PATH" "${good[@]}" "$@" bash "$S" 2>&1); then got=pass; else got=fail; fi
  if [ "$got" = "$expect" ] && [[ "$out" == *"$fragment"* ]]; then
    pass=$((pass + 1))
    r=PASS
  else
    fail=$((fail + 1))
    r=FAIL
  fi
  printf '%-5s %-5s %s\n' "$r" "$got" "$label"
  [ "$r" = PASS ] || printf '      expected %s with "%s", got:\n%s\n' "$expect" "$fragment" "$out"
}

echo "== passes"
t "all good" pass ""
t "contact form off (warns)" pass "Contact form not fully configured" \
  HAS_RESEND_API_KEY=false HAS_TO_EMAIL=false HAS_FROM_EMAIL=false
t "bot gate off" pass "" HUGO_PARAMS_TURNSTILESITEKEY= HAS_TURNSTILE_SECRET_KEY=false

echo "== missing"
t "no HUGO_BASEURL" fail "HUGO_BASEURL not set" HUGO_BASEURL=

echo "== half a bot gate"
t "secret without site key" fail "Bot gate half-configured" HUGO_PARAMS_TURNSTILESITEKEY=
t "site key without secret" fail "Bot gate half-configured" HAS_TURNSTILE_SECRET_KEY=false

echo "== Turnstile test keys"
t "always-pass site key" fail "Turnstile test site key" \
  HUGO_PARAMS_TURNSTILESITEKEY=1x00000000000000000000AA
t "forced-challenge site key" fail "Turnstile test site key" \
  HUGO_PARAMS_TURNSTILESITEKEY=3x00000000000000000000FF
t "test secret key" fail "Turnstile test secret key" TURNSTILE_SECRET_IS_TEST_KEY=true

echo "passed ${pass}, failed ${fail}"
[ "${fail}" = 0 ]
