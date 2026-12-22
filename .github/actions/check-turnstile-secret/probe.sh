#!/usr/bin/env bash
# Sends each Turnstile secret named in SECRET_NAMES to siteverify with a made-up token.
# A live secret answers exactly invalid-input-response; a dead one invalid-input-secret.
# The value is read from this step's env by jq and sent on stdin, never as an argument.
set -euo pipefail

SITEVERIFY=https://challenges.cloudflare.com/turnstile/v0/siteverify
# Cloudflare's published test secrets: https://developers.cloudflare.com/turnstile/troubleshooting/testing/
TEST_SECRET='^[123]x0{31}AA$'
env_name="${DEPLOY_ENV:?}"
fail=0

for name in ${SECRET_NAMES:?}; do
  value="${!name:-}"
  if [ -z "$value" ]; then
    echo "$name is empty: check-deploy-config decides whether that is allowed."
    continue
  fi
  if [[ "$value" =~ $TEST_SECRET ]]; then
    echo "::error title=$name is a test key::Set this site's widget secret on the $env_name environment."
    fail=1
    continue
  fi
  if ! body=$(jq -cn --arg name "$name" '{secret: env[$name], response: "preflight"}' |
    curl -sS --retry 2 --max-time 15 -H 'Content-Type: application/json' -d @- "$SITEVERIFY"); then
    echo "::error title=Turnstile unreachable::siteverify did not answer for $name; re-run the deploy."
    fail=1
    continue
  fi
  if ! codes=$(jq -r 'if .metadata.result_with_testing_key == true then "test-key"
      elif .success == true then "success"
      elif .success == false then (."error-codes" // [] | join(","))
      else "unreadable" end' <<<"$body" 2>/dev/null); then
    codes=unreadable
  fi
  case "$codes" in
    invalid-input-response) echo "$name accepted by Turnstile." ;;
    test-key)
      echo "::error title=$name is a test key::Set this site's widget secret on the $env_name environment."
      fail=1
      ;;
    *input-secret*)
      echo "::error title=$name rejected::Turnstile answered $codes: set this site's widget secret on the $env_name environment."
      fail=1
      ;;
    *)
      echo "::error title=Turnstile gave an unexpected answer::$name: $codes; re-run the deploy if it is transient."
      fail=1
      ;;
  esac
done

exit "$fail"
