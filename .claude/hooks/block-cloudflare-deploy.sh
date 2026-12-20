#!/usr/bin/env bash
# PreToolUse guard for the Cloudflare MCP `execute` tool: deploys happen only
# in CI (docs/deployment.md, "Deploy policy").
#
# Refuses a call whose JavaScript writes to an endpoint that changes what a
# Worker or Pages site serves (see deploy_paths). Reads, tail sessions and
# other provisioning (D1, R2, Access, DNS, KV, Queues) pass. Bash is guarded by
# the permission rules in .claude/settings.json, not here.
#
# It reads the code as text, so code that builds its paths at runtime can get
# past it: it stops mistakes and is not a control.
#
# Tests: block-cloudflare-deploy.test.sh (also run in CI).

if ! command -v jq >/dev/null; then
  echo "block-cloudflare-deploy: jq is not installed, so Cloudflare MCP calls can't be checked for deploys. Install jq." >&2
  exit 2
fi

input=$(cat)
tool=$(jq -r '.tool_name // empty' <<<"$input") || exit 2

# Path fragments of APIs that change what a Worker or Pages site serves.
deploy_paths='/workers/scripts|/workers/services|/workers/workers|/workers/domains|/workers/subdomain|/workers/routes|/workers/dispatch|/workers/assets|/workers/account-settings|/pages/projects|/builds/'

deny() {
  jq -n --arg reason "$1" '{hookSpecificOutput: {hookEventName: "PreToolUse",
    permissionDecision: "deny", permissionDecisionReason: $reason}}'
  exit 0
}

reason="Deploying to Cloudflare is only allowed through CI (docs/deployment.md, Deploy policy). Reads and provisioning are fine; changing Worker code, versions, routes, domains, secrets or settings is not. If this was a read: write method: \"GET\" as a literal, keep the words put, post, patch and delete out of the code, and send writes to other products in a separate call."

case "$tool" in
  mcp__*[Cc]loudflare*)
    # One rule for the whole code, not per cloudflare.request(...) call: a
    # per-call parse is easy to sidestep by aliasing (`const {request} =
    # cloudflare`, `cloudflare["request"](...)`). Deny when a deploy path
    # appears anywhere AND the code has any write method, or a `method` that
    # isn't a quoted literal (a variable could hold "PUT"). The cost: a Worker
    # read next to an unrelated write (e.g. creating a D1 database) in one call
    # is refused too; split them into two calls.
    code=$(jq -r '.tool_input.code // (.tool_input | tostring)' <<<"$input") || exit 2

    # A `..` (or its URL encoding) in the same string as a deploy path can
    # walk out of an allowed path into a deploy one
    # (`/workers/scripts/x/tails/../../y`). No real call needs it.
    q="[^\"'\`]*"
    grep -qiE -- "($deploy_paths)$q(\.\.|%2e)|(\.\.|%2e)$q($deploy_paths)" <<<"$code" && deny "$reason"

    # Tail sessions (POST, DELETE .../tails[/id]) only read logs, so their
    # paths go first. Only a whole tails path is removed: it must end at its
    # closing quote, so nothing can follow it.
    # shellcheck disable=SC2016  # a regex, not an expansion
    seg='[A-Za-z0-9_${}-]+'
    code=$(sed -E "s#/workers/scripts/$seg/tails(/$seg)?([\"'\`])#\\2#g" <<<"$code")

    grep -qE -- "$deploy_paths" <<<"$code" || exit 0
    grep -qiE -- '(^|[^[:alnum:]_])(PUT|POST|PATCH|DELETE)([^[:alnum:]_]|$)' <<<"$code" && deny "$reason"
    # Every `method: "…"` with a quoted value is accounted for above (a write
    # verb denies, "GET" is fine); any other `method` left is non-literal.
    sed -E "s/method[\"']?[[:space:]]*:[[:space:]]*[\"'\`][A-Za-z]*[\"'\`]//g" <<<"$code" |
      grep -qE '(^|[^[:alnum:]_])method([^[:alnum:]_]|$)' && deny "$reason"
    ;;
esac
exit 0
