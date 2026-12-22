#!/usr/bin/env bash
# The deploy configuration check (action.yml runs it). Reads the environment's
# variables as they are and each secret only as HAS_<NAME> "true"/"false", so
# no secret value ever reaches it. Every rule runs, then it fails once, so one
# run lists every problem. Tested by check.test.sh (`bun run check`).
set -uo pipefail

ENVIRONMENT="${ENVIRONMENT:-deploy}"
HUGO_BASEURL="${HUGO_BASEURL:-}"
HUGO_PARAMS_TURNSTILESITEKEY="${HUGO_PARAMS_TURNSTILESITEKEY:-}"
HAS_RESEND_API_KEY="${HAS_RESEND_API_KEY:-false}"
HAS_TO_EMAIL="${HAS_TO_EMAIL:-false}"
HAS_FROM_EMAIL="${HAS_FROM_EMAIL:-false}"
HAS_TURNSTILE_SECRET_KEY="${HAS_TURNSTILE_SECRET_KEY:-false}"
TURNSTILE_SECRET_IS_TEST_KEY="${TURNSTILE_SECRET_IS_TEST_KEY:-false}"

failed=0
fail() {
  echo "::error title=$1::$2"
  failed=1
}
where="on the ${ENVIRONMENT} environment"

# hugo.yaml's baseURL is localhost: every canonical, sitemap and JSON-LD URL
# would point there.
[ -n "${HUGO_BASEURL}" ] || fail "HUGO_BASEURL not set" "Set HUGO_BASEURL ${where}."

# Secrets only ever accumulate on a Worker: a deploy uploads the ones GitHub
# holds and never deletes the rest. So "not in GitHub" means "whatever the
# Worker already holds, possibly nothing"; removing one takes
# `wrangler secret delete` (docs/deployment.md).
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Feature configuration (${ENVIRONMENT})"
    echo ""
    echo "| Secret | In GitHub |"
    echo "|---|---|"
    for name in RESEND_API_KEY TO_EMAIL FROM_EMAIL TURNSTILE_SECRET_KEY; do
      has="HAS_${name}"
      if [ "${!has}" = "true" ]; then state="yes"; else state="**no**, the Worker keeps any earlier value"; fi
      echo "| \`${name}\` | ${state} |"
    done
  } >>"${GITHUB_STEP_SUMMARY}"
fi

# Optional: without all three, the form answers 503 and nothing else breaks.
if [ "${HAS_RESEND_API_KEY}" != "true" ] || [ "${HAS_TO_EMAIL}" != "true" ] || [ "${HAS_FROM_EMAIL}" != "true" ]; then
  echo "::warning title=Contact form not fully configured::Set RESEND_API_KEY, TO_EMAIL and FROM_EMAIL (all secrets) ${where}. A Worker holding none of them answers the form with 503."
fi

# Half a bot gate is worse than none: a secret without the site key rejects
# every submission (no widget, so no token); a site key without the secret
# shows a widget that nothing checks.
if [ "${HAS_TURNSTILE_SECRET_KEY}" = "true" ] && [ -z "${HUGO_PARAMS_TURNSTILESITEKEY}" ]; then
  fail "Bot gate half-configured" "TURNSTILE_SECRET_KEY is set but HUGO_PARAMS_TURNSTILESITEKEY is not ${where}. Set both or neither."
elif [ "${HAS_TURNSTILE_SECRET_KEY}" != "true" ] && [ -n "${HUGO_PARAMS_TURNSTILESITEKEY}" ]; then
  fail "Bot gate half-configured" "HUGO_PARAMS_TURNSTILESITEKEY is set but TURNSTILE_SECRET_KEY is not in GitHub ${where}. Set both or neither."
fi

# Cloudflare's test keys always pass (or always fail): the bot gate would be
# silently off. https://developers.cloudflare.com/turnstile/troubleshooting/testing/
if [[ "${HUGO_PARAMS_TURNSTILESITEKEY}" =~ ^[123]x0{20}[A-F]{2}$ ]]; then
  fail "Turnstile test site key" "HUGO_PARAMS_TURNSTILESITEKEY ${where} is one of Cloudflare's test keys. Use the widget's real site key."
fi
if [ "${TURNSTILE_SECRET_IS_TEST_KEY}" = "true" ]; then
  fail "Turnstile test secret key" "TURNSTILE_SECRET_KEY ${where} is one of Cloudflare's test keys. Use the widget's real secret key."
fi

exit "${failed}"
