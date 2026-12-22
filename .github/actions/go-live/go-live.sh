#!/usr/bin/env bash
# The go-live job's steps in deploy-workers.yml, which staging and production
# share. Run through action.yml beside it (`uses: $/.github/actions/go-live`),
# which loads this file from the workflow's own commit: a release checks out
# the tag it deploys, and an older tag has no copy of it. Tested by
# go-live.test.ts (`bun run test:deploy`), against stubbed bunx, curl and sleep.
#
# Commands:
#   stage    Read the version each Worker serves at 100%, then deploy each new
#            version at 0% beside it, api first. Outputs api_live and www_live,
#            written before anything changes. Applies no triggers: promote
#            does, after the checks.
#   wait     Send the version override until www's build-id and the api's
#            Worker-Version name the new versions: an override that is not
#            applied falls back to the live version without an error. Outputs
#            headers, a `curl -H @file` with what it sent, for the checks.
#   verify   Check the staged versions through those headers (staging must be
#            noindex, production indexable). Reports every failure, then fails
#            once.
#   promote  For the api, then www: apply the Worker's triggers, deploy its new
#            version at 100% and confirm it alone holds 100%. Then wait until
#            plain requests reach both.
#   restore  After a failure. Per Worker, take out the version this run staged
#            and did not promote, if the deployment is still the pair this run
#            made; say what is live and print the commands that put back what
#            was live before. After a promote that succeeded (a late cancel),
#            only say so.
#
# Environment, set by the calling job:
#   WRANGLER_ENV            the wrangler env: "staging" or "production"; never
#                           empty, the top level is a local-only placeholder
#   API_WORKER, WWW_WORKER  deployed Worker names, the override's keys
#   API_VERSION_ID, WWW_VERSION_ID  the versions `upload` made
#   WWW_URL                 the site, without a trailing slash; the api has no
#                           host and answers at ${WWW_URL}/api/health through
#                           www's binding
#   EXPECT_BUILD            the build www's build-id must name: `build`'s
#                           build_id. Not the commit: a redeploy of the live
#                           commit would match the live version too.
#   DEPLOY_LABEL            "staging" or "production", for messages
#   DEPLOY_MESSAGE          the deployment message
#   CLOUDFLARE_ZERO_CLIENT_ID, CLOUDFLARE_ZERO_CLIENT_SECRET  optional Access
#   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID  stage, promote and restore
#   HEADERS                 verify only: wait's headers output
#   PROMOTE, WWW_LIVE, API_LIVE  restore only: the promote step's outcome and
#                           stage's outputs
#   CALL_TIMEOUT, RETRY_DELAY  optional, for tests: the bound on each wrangler
#                           call that reads a deployment or restores one
set -eo pipefail

[ -n "${WRANGLER_ENV}" ] || { echo "::error::WRANGLER_ENV is empty: name the wrangler env to deploy"; exit 1; }
env_arg="--env=${WRANGLER_ENV}"

# Restore runs after something already failed, often the Cloudflare API, and a
# cancelled run gives it 285 s before GitHub kills the job. Wrangler sets no
# request timeout of its own, so each call that reads or restores a deployment
# is cut at 15 s (exit 124) and tried once more 2 s later: at worst
# 2 calls x (15 + 2 + 15) s = 64 s per Worker, 128 s for www and api.
CALL_TIMEOUT="${CALL_TIMEOUT:-15}"
RETRY_DELAY="${RETRY_DELAY:-2}"

# One wrangler call, cut at CALL_TIMEOUT. Warnings go to stderr: callers
# capture stdout, and the runner reads workflow commands from stderr too.
bounded() {
  local rc=0
  timeout "${CALL_TIMEOUT}" bunx wrangler "$@" || rc=$?
  [ "${rc}" -ne 124 ] || echo "::warning::wrangler $1 $2 timed out after ${CALL_TIMEOUT} s" >&2
  return "${rc}"
}

# $1: what failed, for the warning; the rest: the command, run twice at most.
retry() {
  local what=$1
  shift
  "$@" && return 0
  echo "::warning::${what} failed (attempt 1 of 2), retrying" >&2
  sleep "${RETRY_DELAY}"
  "$@"
}

# A curl `-H @file` for every request: the Access service token when there is
# one, plus the version override for $1 = override.
headers_file() {
  local file="${RUNNER_TEMP}/go-live-$1.headers"
  (
    umask 077
    {
      if [ -n "${CLOUDFLARE_ZERO_CLIENT_ID}" ] && [ -n "${CLOUDFLARE_ZERO_CLIENT_SECRET}" ]; then
        echo "CF-Access-Client-Id: ${CLOUDFLARE_ZERO_CLIENT_ID}"
        echo "CF-Access-Client-Secret: ${CLOUDFLARE_ZERO_CLIENT_SECRET}"
      fi
      if [ "$1" = override ]; then
        echo "Cloudflare-Workers-Version-Overrides: ${API_WORKER}=\"${API_VERSION_ID}\", ${WWW_WORKER}=\"${WWW_VERSION_ID}\""
      fi
    } > "${file}"
  )
  echo "${file}"
}

# From a www page on stdin: its build-id meta, the run id and attempt that built it.
build_of() {
  grep -o 'build-id[^>]*' | grep -oE '[0-9]+-[0-9]+' | head -1 || true
}

# $1: api or www. Prints its deployment. Output that is not JSON with a
# versions array is a failed read.
read_deployment() {
  local out
  out=$(bounded deployments status --cwd "services/$1" "${env_arg}" --json) || return 1
  jq -e '.versions | type == "array"' <<< "${out}" > /dev/null 2>&1 || return 1
  printf '%s\n' "${out}"
}

deployment() {
  retry "wrangler deployments status for $1" read_deployment "$1"
}

# From a deployment on stdin: the version at 100%. A version staged at 0% can
# sit beside it.
at_100() {
  jq -r '[.versions[] | select(.percentage == 100) | .version_id] | first // empty'
}

# From a deployment on stdin: true when $1 alone holds 100%.
alone() {
  jq -e --arg v "$1" '(.versions | length) == 1 and .versions[0].version_id == $v and .versions[0].percentage == 100' > /dev/null
}

live() {
  deployment "$1" | at_100
}

# This also syncs the non-versioned settings (logpush, observability, tail
# consumers) from this commit's config, which restore does not undo.
stage_one() {
  if [ "$2" = "$3" ]; then
    echo "$1 already serves $2."
    return
  fi
  bunx wrangler versions deploy --cwd "services/$1" "${env_arg}" "$2@0%" "$3@100%" \
    --message "${DEPLOY_MESSAGE} (staged)" --yes
  echo "Staged $1 $2 at 0%; $3 still serves all traffic."
}

cmd_stage() {
  local api_now www_now
  api_now=$(live api)
  www_now=$(live www)
  if [ -z "${api_now}" ] || [ -z "${www_now}" ]; then
    echo "::error::a Worker has no version at 100% (api '${api_now}', www '${www_now}'); finish or roll back that deployment first"
    exit 1
  fi
  echo "api_live=${api_now}" >> "$GITHUB_OUTPUT"
  echo "www_live=${www_now}" >> "$GITHUB_OUTPUT"

  # No `triggers deploy` here: it changes the live hostnames at once, so
  # promote runs it, after the checks.
  stage_one api "${API_VERSION_ID}" "${api_now}"
  stage_one www "${WWW_VERSION_ID}" "${www_now}"
}

# $1: override (before promoting) or plain (after). An override takes a few
# seconds to reach every edge location, so an early miss is expected: plain
# curl, no error until the last attempt.
wait_for() {
  local headers www api attempt
  local what="${DEPLOY_LABEL} serves"
  [ "$1" = override ] && what="the override reaches"
  headers=$(headers_file "$1")
  for attempt in $(seq 1 12); do
    www=$(curl -sf --max-time 20 -H @"${headers}" "${WWW_URL}/" | build_of || true)
    api=$(curl -sf -o /dev/null -D - --max-time 20 -H @"${headers}" "${WWW_URL}/api/health" | tr -d '\r' | grep -i '^worker-version:' | cut -d' ' -f2 || true)
    if [ "${www}" = "${EXPECT_BUILD}" ] && [ "${api}" = "${API_VERSION_ID}" ]; then
      echo "headers=${headers}" >> "$GITHUB_OUTPUT"
      echo "Now ${what} www build ${www} and api ${api}."
      return 0
    fi
    echo "Attempt ${attempt}: ${what} www build '${www}' and api '${api}'; waiting for ${EXPECT_BUILD} and '${API_VERSION_ID}'."
    sleep 5
  done
  echo "::error::${what} www build-id '${www}' and api version '${api}', expected ${EXPECT_BUILD} and '${API_VERSION_ID}'"
  return 1
}

# Every request carries wait's headers (the Access token, the override).
# Assertions read `<<<`, not a pipe: under pipefail `printf | grep -q` can fail
# on SIGPIPE when grep matches early.
cmd_verify() {
  : "${HEADERS:?HEADERS must name the headers file wait wrote}"
  local fail=0 retries=12 miss line staging=false
  [ "${WRANGLER_ENV}" = staging ] && staging=true
  err() { echo "::error::$*"; fail=1; }
  # Retries a dropped connection or a 5xx, so one blip does not fail a good
  # deploy; status() never retries the 4xx it reports.
  request() { curl -s --max-time 20 --retry 3 --retry-all-errors --retry-delay 2 -H @"${HEADERS}" "$@"; }
  status() { request -o /dev/null -w '%{http_code}' "$@" || true; }
  # A failed read is a miss for retried(), not an error of its own.
  get() { request -f "$1" || { echo "fetch failed: GET $1"; return 1; }; }
  head_of() {
    local out
    out=$(request -f -I "$1") || { echo "fetch failed: HEAD $1"; return 1; }
    tr -d '\r' <<< "${out}"
  }

  # The override spreads unevenly, so a read right after wait can still land on
  # the live version (uxcringe.com run 51019078293 read the live commit just
  # after its wait passed). retried CHECK runs a check_* function, which prints
  # one line per miss, until it passes. All checks share 12 retries 5 s apart,
  # wait's window again: past that a miss is real, and N failing checks cannot
  # stretch verify to N minutes.
  retried() {
    while ! miss=$("$@"); do
      if [ "${retries}" = 0 ]; then
        while IFS= read -r line; do err "${line}"; done <<< "${miss}"
        return 0
      fi
      retries=$((retries - 1))
      echo "Retrying in 5 s (${retries} retries left): ${miss//$'\n'/; }"
      sleep 5
    done
  }

  # Without it, a read that lands on the live version checks the live build.
  check_build() {
    local home build
    home=$(get "${WWW_URL}/") || { echo "${home}"; return 1; }
    build=$(build_of <<< "${home}")
    [ "${build}" = "${EXPECT_BUILD}" ] || { echo "www serves build '${build}', not ${EXPECT_BUILD}"; return 1; }
  }

  # Staging must never be indexed: its pages are self-canonical copies of
  # production, and its build adds the rule to the generated _headers.
  # Production must be indexable. The CSP comes from the generated _headers: a
  # zone Transform Rule that sets the same header would replace it (docs/CSP.md).
  check_home_headers() {
    local headers rc=0
    headers=$(head_of "${WWW_URL}/") || { echo "${headers}"; return 1; }
    if [ "${staging}" = true ]; then
      grep -qi '^x-robots-tag: noindex' <<< "${headers}" || { echo "${WWW_URL}/ is missing X-Robots-Tag: noindex"; rc=1; }
    elif grep -qi '^x-robots-tag:' <<< "${headers}"; then
      echo "${WWW_URL}/ sends X-Robots-Tag — production would drop out of search"
      rc=1
    fi
    grep -qi '^x-content-type-options: nosniff' <<< "${headers}" \
      || { echo "${WWW_URL}/ is missing X-Content-Type-Options: nosniff"; rc=1; }
    grep -qi "^content-security-policy: .*frame-ancestors 'none'" <<< "${headers}" \
      || { echo "${WWW_URL}/ is not serving the site's CSP — a zone Transform Rule may be overriding it (docs/CSP.md)"; rc=1; }
    return "${rc}"
  }

  # Unknown paths must return a real 404 (not_found_handling: 404-page), never
  # a 200 that Google files as a soft 404. /404 itself answers 200; that page
  # carries robots noindex (services/www/tests/e2e/seo.spec.ts).
  check_404() {
    local code
    code=$(status "${WWW_URL}/no-such-page-${GITHUB_RUN_ID}/")
    [ "${code}" = "404" ] || { echo "an unknown path returned ${code}, expected 404"; return 1; }
  }

  # The form's path must reach the api through www's binding (the override
  # carries the api's entry along): its own validation answers an empty body.
  # A 405 or the site's 404 page means run_worker_first or the binding is wrong.
  check_form() {
    local form
    form=$(request -w '\n%{http_code}' -X POST -H 'Content-Type: application/json' --data '{}' "${WWW_URL}/api/contact" || true)
    [ "${form##*$'\n'}" = "400" ] && grep -q '"Missing required fields"' <<< "${form%$'\n'*}" && return 0
    echo "POST ${WWW_URL}/api/contact answered ${form##*$'\n'}, expected the api's 400 Missing required fields"
    return 1
  }

  # Agent-facing text stays crawlable but must never be indexed, or every page
  # ships a full-text duplicate at a second URL. Production sets it by its own
  # rules in the generated _headers; on staging the site-wide rule covers it.
  check_agent_text() {
    local headers path paths=(/llms.txt /about/index.md) rc=0
    [ "${staging}" = true ] || paths=(/llms.txt /llms-full.txt /index.md /about/index.md)
    for path in "${paths[@]}"; do
      headers=$(head_of "${WWW_URL}${path}") || { echo "${headers}"; rc=1; continue; }
      grep -qi '^x-robots-tag: *noindex' <<< "${headers}" || { echo "${path} is missing X-Robots-Tag: noindex"; rc=1; }
    done
    return "${rc}"
  }

  # Taxonomy listings stay out of the index, and so out of the sitemap.
  check_taxonomies() {
    local body path rc=0
    for path in /tags/ /categories/; do
      body=$(get "${WWW_URL}${path}") || { echo "${body}"; rc=1; continue; }
      grep -qE 'name="?robots"?[^>]*noindex' <<< "${body}" || { echo "${path} is missing its noindex robots meta"; rc=1; }
    done
    body=$(get "${WWW_URL}/sitemap.xml") || { echo "${body}"; return 1; }
    if grep -qE '<loc>[^<]*/(tags|categories)/' <<< "${body}"; then
      echo "sitemap.xml advertises taxonomy URLs"
      rc=1
    fi
    return "${rc}"
  }

  # robots.txt is Hugo's, granting every content signal. Cloudflare's managed
  # robots.txt would prepend Disallow rules for AI bots (docs/seo.md).
  check_robots_txt() {
    local robots rc=0
    robots=$(get "${WWW_URL}/robots.txt") || { echo "${robots}"; return 1; }
    grep -q '^Content-Signal: search=yes, ai-input=yes, ai-train=yes$' <<< "${robots}" \
      || { echo "robots.txt does not grant every content signal (docs/seo.md)"; rc=1; }
    if grep -qi '^Disallow:' <<< "${robots}"; then
      echo "robots.txt disallows something — is Cloudflare's managed robots.txt on? (docs/seo.md)"
      rc=1
    fi
    return "${rc}"
  }

  # The api's health, through www's binding, is wait's check (its
  # Worker-Version must name the staged version).
  retried check_build
  retried check_home_headers
  retried check_404
  retried check_form
  retried check_agent_text
  if [ "${staging}" = false ]; then
    retried check_taxonomies
    retried check_robots_txt
  fi

  # The zone's settings, which no deploy changes: not version-dependent, so
  # not retried, and production only.
  if [ "${staging}" = false ]; then
    local bot code home
    # A 403 is the zone's "Block AI bots" rule (docs/seo.md, "AI crawlers: allowed").
    for bot in ClaudeBot/1.0 GPTBot/1.2 PerplexityBot/1.0 Google-Extended; do
      code=$(status -A "Mozilla/5.0 (compatible; ${bot})" "${WWW_URL}/")
      [ "${code}" = "200" ] || err "${WWW_URL}/ returned ${code} to ${bot} — the zone is blocking AI crawlers (docs/seo.md)"
    done
    # Reported, never failed.
    code=$(status "http://${WWW_URL#https://}/")
    [ "${code}" = "301" ] || echo "::warning::http://${WWW_URL#https://}/ returned ${code}, expected 301 — turn on Always Use HTTPS"
    home=$(request -I "${WWW_URL}/" | tr -d '\r' || true)
    grep -qi '^strict-transport-security:' <<< "${home}" \
      || echo "::warning::no Strict-Transport-Security header — enable HSTS under SSL/TLS -> Edge Certificates"
  fi

  [ "${fail}" = 0 ] || exit 1
  echo "The staged versions passed every check."
}

# $1 worker, $2 its new version. An uploaded version brings no triggers;
# `triggers deploy` (experimental) replaces the Worker's whole set with this
# commit's (routes, custom domains, crons, the workers.dev and Preview URL
# switches) at once, and nothing undoes it: hence here, after the checks, just
# before the version itself. --show-diff logs what it replaces, the record for
# putting it back by hand.
promote_one() {
  local now
  bunx wrangler triggers deploy --cwd "services/$1" "${env_arg}" --show-diff
  bunx wrangler versions deploy --cwd "services/$1" "${env_arg}" "$2@100%" --message "${DEPLOY_MESSAGE}" --yes
  now=$(deployment "$1") || { echo "::error::could not read $1's deployment after its promote"; return 1; }
  alone "$2" <<< "${now}" \
    || { echo "::error::$1 is not $2 alone at 100% after its promote: $(jq -c '.versions' <<< "${now}")"; return 1; }
  echo "Promoted $1 $2 to all traffic."
}

# api first: the new site may post to an api change, never the reverse.
cmd_promote() {
  promote_one api "${API_VERSION_ID}"
  # `triggers deploy` uploads no assets, but fails unless www's
  # assets.directory exists.
  mkdir -p services/www/public
  promote_one www "${WWW_VERSION_ID}"
  # The checks ran on these versions; this only confirms plain requests reach them.
  wait_for plain
}

restore_live() {
  bounded versions deploy --cwd "services/$1" "${env_arg}" "$2@100%" \
    --message "${DEPLOY_MESSAGE} (staged versions removed)" --yes
}

# $1 worker, $2 the version it served before this run, $3 the version this run
# staged. Sets state[$1], in the caller's array:
#   none      stage never recorded what was live: nothing to compare with
#   unstaged  still this run's pair ($3 at 0%, $2 at 100%), so $2 is deployed
#             alone at 100%. At 0% $3 serves no visitor, but it still answers
#             anyone who sends the override, and its id is in this public log.
#   clean     $2 alone at 100%: nothing staged reached Cloudflare
#   promoted  $3 alone at 100%: its promote landed
#   left      anything else (a later deploy, a rollback): not this run's to undo
# Returns 1 when the read or the restore failed after its retry. Explicit
# returns: called as `unstage_one … || …`, so `set -e` is off here.
unstage_one() {
  local now
  state[$1]=none
  [ -n "$2" ] || return 0
  now=$(deployment "$1") || return 1
  if jq -e --arg live "$2" --arg staged "$3" '(.versions | length) == 2
      and any(.versions[]; .version_id == $live and .percentage == 100)
      and any(.versions[]; .version_id == $staged and .percentage == 0)' <<< "${now}" > /dev/null; then
    retry "wrangler versions deploy for $1" restore_live "$1" "$2" || return 1
    state[$1]=unstaged
  elif alone "$2" <<< "${now}"; then
    state[$1]=clean
  elif alone "$3" <<< "${now}"; then
    state[$1]=promoted
  else
    state[$1]=left
  fi
}

# Deploys run only in CI, so the way back is rollback.yml, not a local wrangler.
rollback_cmd() {
  echo "gh workflow run rollback.yml -f environment=${WRANGLER_ENV} -f worker=$1 -f version_id=$2 -f reason=\"Restore after go-live\""
}

# A cancel that lands after a successful promote still runs restore: the new
# versions are live and there is nothing to take out.
#
# Otherwise each Worker is taken back to what it served before, unless its
# promote landed: after a failed check nothing was promoted; after a failed or
# cancelled promote the api may be live and www not, which the api-first order
# already requires to work. A promoted Worker is left live with the command
# that puts the old version back, because re-running go-live may be the better
# fix. www first, so a new site never meets an old api.
cmd_restore() {
  local w failed="" live_var new_var
  local -A state=()
  if [ "${PROMOTE}" = success ]; then
    echo "## go-live promoted both versions; the run was cancelled afterwards. ${DEPLOY_LABEL} serves the new versions" >> "$GITHUB_STEP_SUMMARY"
    return 0
  fi

  unstage_one www "${WWW_LIVE}" "${WWW_VERSION_ID}" || { state[www]=failed; failed="${failed} www"; }
  unstage_one api "${API_LIVE}" "${API_VERSION_ID}" || { state[api]=failed; failed="${failed} api"; }
  {
    case "${PROMOTE}" in
      failure | cancelled) echo "## promote ${PROMOTE/failure/failed}: where each Worker stopped" ;;
      *) echo "## go-live stopped before promoting: ${DEPLOY_LABEL} still serves what it served before" ;;
    esac
    echo ""
    for w in www api; do
      live_var="${w^^}_LIVE"
      new_var="${w^^}_VERSION_ID"
      case "${state[${w}]}" in
        none) echo "- ${w}: stage never read what was live, so nothing was changed." ;;
        unstaged) echo "- ${w}: the version this run staged was taken out again, so the override no longer reaches it; ${!live_var} serves all traffic." ;;
        clean) echo "- ${w}: nothing staged; ${!live_var} serves all traffic." ;;
        promoted) echo "- ${w}: ${!new_var} is live (its promote landed). To put back ${!live_var}: \`$(rollback_cmd "${w}" "${!live_var}")\`" ;;
        left) echo "- ${w}: no longer the pair this run staged (a later deploy or a rollback), so left as it is." ;;
        failed) echo "- ${w}: taking ${!new_var} out failed. It serves no visitor, but the override still reaches it until the next deploy, or until you run: \`$(rollback_cmd "${w}" "${!live_var}")\`" ;;
      esac
    done
    echo ""
    echo "Not undone here: the triggers (routes, custom domains) a promote applied, and the non-versioned settings (logpush, observability, tail consumers) the 0% stage synced from this commit's config."
  } >> "$GITHUB_STEP_SUMMARY"
  if [ -n "${failed}" ]; then
    echo "::error::could not take the staged versions out of:${failed} (see the run summary)"
    return 1
  fi
}

case "$1" in
  stage) cmd_stage ;;
  wait) wait_for override ;;
  verify) cmd_verify ;;
  promote) cmd_promote ;;
  restore) cmd_restore ;;
  *)
    echo "::error::go-live.sh: unknown command '$1' (stage, wait, verify, promote, restore)"
    exit 2
    ;;
esac
