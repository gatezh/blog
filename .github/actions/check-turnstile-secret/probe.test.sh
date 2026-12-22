#!/usr/bin/env bash
# Tests probe.sh against a stub `curl` first on PATH. The stub logs its arguments and
# stdin, and prints the answer named by STUB_ANSWER.
set -uo pipefail

S="$(cd "$(dirname "$0")" && pwd)/probe.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"

cat >"$T/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "ARGS $*" >>"$STUB_LOG"
echo "BODY $(cat)" >>"$STUB_LOG"
answer="$STUB_ANSWER"
# A second secret gets STUB_ANSWER2 when set.
if [ -n "${STUB_ANSWER2:-}" ] && [ -f "$STUB_LOG.first" ]; then answer="$STUB_ANSWER2"; fi
touch "$STUB_LOG.first"
case "$answer" in
  live) echo '{"success":false,"error-codes":["invalid-input-response"],"messages":[]}' ;;
  dead) echo '{"success":false,"error-codes":["invalid-input-secret"],"messages":[]}' ;;
  missing) echo '{"success":false,"error-codes":["missing-input-secret"],"messages":[]}' ;;
  internal) echo '{"success":false,"error-codes":["internal-error"],"messages":[]}' ;;
  success) echo '{"success":true,"error-codes":[],"hostname":"example.com"}' ;;
  testfail) echo '{"success":false,"error-codes":["invalid-input-response"],"metadata":{"result_with_testing_key":true}}' ;;
  testpass) echo '{"success":true,"error-codes":[],"metadata":{"result_with_testing_key":true}}' ;;
  html) echo '<html>oops</html>' ;;
  down) echo 'curl: (28) Operation timed out' >&2; exit 28 ;;
esac
STUB
chmod +x "$T/bin/curl"

LIVE=0x4AAAAAAAlivesecretvalue000000000
passed=0
failed=0
last=
ok() { echo "PASS $1"; passed=$((passed + 1)); }
ko() { echo "FAIL $1"; failed=$((failed + 1)); }
# t LABEL pass|fail OUTPUT-FRAGMENT [NAME=VALUE ...]
t() {
  local label="$1" want="$2" frag="$3" rc got out
  shift 3
  : >"$T/log"
  rm -f "$T/log.first"
  out="$(env -i PATH="$T/bin:$PATH" STUB_LOG="$T/log" DEPLOY_ENV=staging SECRET_NAMES=TURNSTILE_SECRET_KEY \
    TURNSTILE_SECRET_KEY="$LIVE" STUB_ANSWER=live "$@" bash "$S" 2>&1)"
  rc=$?
  last="$out"
  got=pass
  [ "$rc" -eq 0 ] || got=fail
  if [ "$got" = "$want" ] && [[ "$out" == *"$frag"* ]]; then
    ok "$label"
  else
    ko "$label (wanted $want with '$frag'; got $got)"
    printf '    out: %s\n' "$out"
  fi
}
calls() { grep -c '^ARGS' "$T/log"; }

t "a live secret passes" pass "TURNSTILE_SECRET_KEY accepted by Turnstile."
if [ "$(calls)" = 1 ] && grep -q "^BODY .*\"secret\": *\"$LIVE\"" "$T/log" && grep -q '"response": *"preflight"' "$T/log"; then
  ok "the secret and a dummy token go in the JSON body"
else
  ko "the secret and a dummy token go in the JSON body"
fi
if grep -q "^ARGS.*$LIVE" "$T/log"; then ko "the secret is never an argument"; else ok "the secret is never an argument"; fi

t "invalid-input-secret fails" fail "TURNSTILE_SECRET_KEY rejected::Turnstile answered invalid-input-secret" STUB_ANSWER=dead
t "missing-input-secret fails" fail "rejected::Turnstile answered missing-input-secret" STUB_ANSWER=missing
t "internal-error fails" fail "unexpected answer::TURNSTILE_SECRET_KEY: internal-error" STUB_ANSWER=internal
t "success without the test-key flag fails" fail "unexpected answer::TURNSTILE_SECRET_KEY: success" STUB_ANSWER=success
t "an unreadable answer fails" fail "unexpected answer::TURNSTILE_SECRET_KEY: unreadable" STUB_ANSWER=html
t "a test key's failing answer fails" fail "is a test key" STUB_ANSWER=testfail
t "a test key's passing answer fails" fail "is a test key" STUB_ANSWER=testpass
t "curl failing fails" fail "Turnstile unreachable" STUB_ANSWER=down

for n in 1 2 3; do
  key="${n}x$(printf '0%.0s' {1..31})AA"
  t "test key ${n}x… fails" fail "TURNSTILE_SECRET_KEY is a test key" TURNSTILE_SECRET_KEY="$key"
  if [ "$(calls)" = 0 ]; then ok "test key ${n}x… calls nothing"; else ko "test key ${n}x… calls nothing"; fi
  if [[ "$last" != *"$key"* ]]; then ok "test key ${n}x… is never printed"; else ko "test key ${n}x… is never printed"; fi
done

t "an empty secret is skipped" pass "TURNSTILE_SECRET_KEY is empty" TURNSTILE_SECRET_KEY=
if [ "$(calls)" = 0 ]; then ok "an empty secret calls nothing"; else ko "an empty secret calls nothing"; fi

t "a dead second secret fails" fail "OTHER_TURNSTILE_SECRET rejected" \
  SECRET_NAMES="TURNSTILE_SECRET_KEY OTHER_TURNSTILE_SECRET" OTHER_TURNSTILE_SECRET=0x4AAAAAAAother STUB_ANSWER2=dead

echo "passed $passed, failed $failed"
[ "$failed" -eq 0 ]
