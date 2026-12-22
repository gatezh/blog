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
    www=$(curl -sf --max-time 20 -H @"${headers}" "${WWW_URL}/" | grep -o 'build-id[^>]*' | grep -oE '[0-9]+-[0-9]+' | head -1 || true)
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
  promote) cmd_promote ;;
  restore) cmd_restore ;;
  *)
    echo "::error::go-live.sh: unknown command '$1' (stage, wait, promote, restore)"
    exit 2
    ;;
esac
