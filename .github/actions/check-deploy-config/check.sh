#!/usr/bin/env bash
# The deploy configuration check (action.yml runs it). Reads the environment's
# variables as they are and each secret only as HAS_<NAME> "true"/"false", so
# no secret value ever reaches it. Every rule runs, then it fails once, so one
# run lists every problem. Tested by check.test.sh (`bun run check`).
set -uo pipefail

ENVIRONMENT="${ENVIRONMENT:-deploy}"
ALLOWED_ORIGIN="${ALLOWED_ORIGIN:-}"
HUGO_BASEURL="${HUGO_BASEURL:-}"
HUGO_PARAMS_APIURL="${HUGO_PARAMS_APIURL:-}"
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

# Without it the Worker answers every request with 503 CONFIG_ERROR.
[ -n "${ALLOWED_ORIGIN}" ] || fail "ALLOWED_ORIGIN not set" "Set ALLOWED_ORIGIN ${where}."

# CORS compares it to the Origin header byte for byte: a path or a trailing
# slash never matches, and every form POST fails.
if [ -n "${ALLOWED_ORIGIN}" ] && ! [[ "${ALLOWED_ORIGIN}" =~ ^https?://[^/]+$ ]]; then
  fail "ALLOWED_ORIGIN is not an origin" "ALLOWED_ORIGIN ${where} must be a bare origin like https://gatezh.com (no path, no trailing slash)."
fi

# hugo.yaml's baseURL is localhost: every canonical, sitemap and JSON-LD URL
# would point there.
[ -n "${HUGO_BASEURL}" ] || fail "HUGO_BASEURL not set" "Set HUGO_BASEURL ${where}."

# The api's public URL: the deploy checks' target, and the form's POST target
# in a redeployed tag from before the form posted same-origin to /api/contact.
if [ -z "${HUGO_PARAMS_APIURL}" ]; then
  echo "::warning title=HUGO_PARAMS_APIURL not set::A release skips the api's checks, and a redeployed older tag's form has nowhere to POST. Set HUGO_PARAMS_APIURL ${where}."
elif [[ "${HUGO_PARAMS_APIURL}" == *.workers.dev* ]]; then
  # No Worker serves workers.dev (wrangler.jsonc), so such a URL ships a dead form.
  fail "HUGO_PARAMS_APIURL is a workers.dev URL" "workers.dev is off for every Worker. Point HUGO_PARAMS_APIURL ${where} at the api's custom domain."
elif ! [[ "${HUGO_PARAMS_APIURL}" =~ ^https?://[^/]+$ ]]; then
  # An older form POSTs to it as is and the deploy checks append "/": a path
  # or a trailing slash misses the api's route.
  fail "HUGO_PARAMS_APIURL is not an origin" "HUGO_PARAMS_APIURL ${where} must be a bare origin like https://api.gatezh.com (no path, no trailing slash)."
fi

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
