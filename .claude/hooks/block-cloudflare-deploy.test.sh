#!/usr/bin/env bash
# Test cases for .claude/hooks/block-cloudflare-deploy.sh
# Only the Cloudflare MCP `execute` tool is checked by the hook; Bash is
# guarded by the permission rules in .claude/settings.json. Needs bash and jq.
# Exits non-zero if any case fails (CI runs it).
# shellcheck disable=SC2016  # the payloads are JavaScript, kept literal
set +B  # bash 3.2 (macOS) brace-expands {a, b} inside "$(mk "…")"
H="$(dirname "$0")/block-cloudflare-deploy.sh"
M=mcp__plugin_cloudflare_cloudflare__execute
pass=0; fail=0
t() {
  local label="$1" expect="$2" payload="$3" out got r
  out=$(printf '%s' "$payload" | bash "$H")
  got=$([ -n "$out" ] && jq -r .hookSpecificOutput.permissionDecision <<<"$out" || echo allow)
  if [ "$got" = "$expect" ]; then pass=$((pass+1)); r=PASS; else fail=$((fail+1)); r=FAIL; fi
  printf "%-5s %-5s %s\n" "$r" "$got" "$label"
}
mk() { jq -cn --arg c "$1" --arg t "$M" '{tool_name:$t, tool_input:{code:$c}}'; }

echo "== setup and everyday calls (allow)"
t "inventory (all GET)"                          allow "$(mk 'async()=>{const r=(p)=>cloudflare.request({method:"GET",path:p});await r(`/accounts/${accountId}/workers/scripts`);await r(`/accounts/${accountId}/workers/domains`)}')"
t "create D1 + R2 + CORS"                        allow "$(mk 'async()=>{await cloudflare.request({method:"POST",path:`/accounts/${accountId}/d1/database`});await cloudflare.request({method:"PUT",path:`/accounts/${accountId}/r2/buckets/x/cors`})}')"
t "Access create + rename"                       allow "$(mk 'async()=>{await cloudflare.request({method:"POST",path:`${base}/apps`});await cloudflare.request({method:"PUT",path:`${A}/access/service_tokens/2`})}')"
t "D1 query"                                     allow "$(mk 'async()=>cloudflare.request({method:"POST",path:`${A}/d1/database/u/query`,body:{sql:"SELECT 1"}})')"
# The whole-code rule refuses a Worker read next to any write; the fix is two
# calls. Accepted: per-call parsing could be sidestepped by aliasing.
t "list Workers + create D1 in one call"         deny  "$(mk 'async()=>{await cloudflare.request({method:"GET",path:`/accounts/${accountId}/workers/scripts`});return cloudflare.request({method:"POST",path:`/accounts/${accountId}/d1/database`})}')"
t "tail logs"                                    allow "$(mk 'async()=>cloudflare.request({method:"POST",path:`/accounts/${accountId}/workers/scripts/my-worker/tails`})')"
t "observability log query (POST)"               allow "$(mk 'async()=>cloudflare.request({method:"POST",path:`/accounts/${accountId}/workers/observability/telemetry/query`})')"
t "KV + Queues writes"                           allow "$(mk 'async()=>{await cloudflare.request({method:"POST",path:`/accounts/a/storage/kv/namespaces`});await cloudflare.request({method:"POST",path:`/accounts/a/queues`})}')"
t "DNS record create"                            allow "$(mk 'async()=>cloudflare.request({method:"POST",path:`/zones/z/dns_records`,body:{}})')"
t "MCP docs tool"                                allow '{"tool_name":"mcp__plugin_cloudflare_cloudflare__docs","tool_input":{"query":"workers scripts deploy"}}'

echo "== deploys (deny)"
t "upload script (PUT)"                          deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/${accountId}/workers/scripts/my-worker`})')"
t "deploy version"                               deny  "$(mk "async()=>cloudflare.request({method: 'POST', path: \`/accounts/a/workers/scripts/my-worker/deployments\`})")"
t "method in a variable"                         deny  "$(mk 'async()=>{const m="PUT";return cloudflare.request({method:m,path:`/accounts/a/workers/scripts/x`})}')"
t "path in a variable + write"                   deny  "$(mk 'async()=>{const p=`/accounts/a/workers/scripts/x`;return cloudflare.request({method:"PUT",path:p})}')"
t "GET workers + PUT script in one call"         deny  "$(mk 'async()=>{await cloudflare.request({method:"GET",path:`/accounts/a/workers/scripts`});return cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x`})}')"
t "tail + upload in one call"                    deny  "$(mk 'async()=>{await cloudflare.request({method:"POST",path:`/accounts/a/workers/scripts/x/tails`});return cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x`})}')"
t "custom domain"                                deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/domains`})')"
t "zone route"                                   deny  "$(mk 'async()=>cloudflare.request({method:"POST",path:`/zones/z/workers/routes`})')"
t "pages deployment"                             deny  "$(mk 'async()=>cloudflare.request({method:"POST",path:`/accounts/a/pages/projects/p/deployments`})')"
t "environment script content"                   deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/services/api/environments/production/content`})')"
t "workers.dev subdomain"                        deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/subdomain`})')"
t "account settings"                             deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/account-settings`})')"
t "server name with a capital C"                 deny  "$(M=mcp__Cloudflare__execute mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x`})')"
t "worker secret put"                            deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x/secrets`})')"
t "self-test snippet: path + PUT, never sent"    deny  "$(mk 'async()=>{const neverSent={method:"PUT",path:`/accounts/x/workers/scripts/t`};return "noop"}')"

echo "== MCP text tricks"
t "space before the call's parenthesis"          deny  "$(mk 'async()=>cloudflare.request ({method:"PUT",path:`/accounts/a/workers/scripts/x`})')"
t "request taken by reference"                   deny  "$(mk 'async()=>{const r=cloudflare.request.bind(cloudflare);return r({method:"PUT",path:`/accounts/a/workers/scripts/x`})}')"
t "request destructured (alias)"                 deny  "$(mk 'async()=>{const {request}=cloudflare;return request({method:"PUT",path:`/accounts/a/workers/scripts/x`})}')"
t "request by bracket access"                    deny  "$(mk 'async()=>cloudflare["request"]({method:"PUT",path:`/accounts/a/workers/scripts/x`})')"
t "lowercase method"                             deny  "$(mk 'async()=>cloudflare.request({method:"put",path:`/accounts/a/workers/scripts/x`})')"
t "shorthand method property"                    deny  "$(mk 'async()=>{const method=pick();return cloudflare.request({method,path:`/accounts/a/workers/scripts/x`})}')"
t "method from a ternary"                        deny  "$(mk 'async()=>cloudflare.request({method:w?m:"GET",path:`/accounts/a/workers/scripts/x`})')"
t "GET Worker settings only"                     allow "$(mk 'async()=>cloudflare.request({method:"GET",path:`/accounts/a/workers/scripts/x/settings`})')"
t "no method (a GET) on a deploy path"           allow "$(mk 'async()=>cloudflare.request({path:`/accounts/a/workers/scripts`})')"
t "write in a variable, no deploy path"          allow "$(mk 'async()=>{const m="POST";return cloudflare.request({method:m,path:`/accounts/a/d1/database`})}')"
t "PUT, then a GET literal later in the call"    deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x`,body:{method:"GET"}})')"

echo "== paths that walk out of a tails path (deny)"
t "tails/../.. into a script"                    deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x/tails/../../y`})')"
t "tails/<id>/.. into a script"                  deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x/tails/t1/../../y`})')"
t "URL-encoded dots"                             deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x/tails/%2E%2E/%2e%2e/y`})')"
t "dots before the deploy path"                  deny  "$(mk 'async()=>cloudflare.request({method:"POST",path:`/accounts/a/d1/../workers/scripts/y`})')"
t "dots even with GET"                           deny  "$(mk 'async()=>cloudflare.request({method:"GET",path:`/accounts/a/workers/scripts/x/../y`})')"
t "tails path with text after it"                deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:`/accounts/a/workers/scripts/x/tails${p}`})')"
t "tails path, then a separate string"           deny  "$(mk 'async()=>cloudflare.request({method:"PUT",path:"/accounts/a/workers/scripts/x/tails/"+"../y"})')"

echo "== tails and spreads stay allowed"
t "delete a tail session"                        allow "$(mk 'async()=>cloudflare.request({method:"DELETE",path:`/accounts/${accountId}/workers/scripts/my-worker/tails/${tailId}`})')"
t "spread next to a D1 write"                    allow "$(mk 'async()=>{const o={method:"POST"};return cloudflare.request({...o,path:`/accounts/a/d1/database`})}')"
t "spread next to a Worker read"                 allow "$(mk 'async()=>{const o={method:"GET"};return cloudflare.request({...o,path:`/accounts/a/workers/scripts`})}')"

echo "== other tools are not this hook's job"
t "a Bash call is ignored"                       allow '{"tool_name":"Bash","tool_input":{"command":"wrangler deploy"}}'

echo "== input that is not JSON is refused (exit 2)"
printf 'not json' | bash "$H" 2>/dev/null
if [ $? -eq 2 ]; then pass=$((pass+1)); echo "PASS  exit2 not JSON"; else fail=$((fail+1)); echo "FAIL  not JSON"; fi

echo "passed $pass, failed $fail"
exit $((fail > 0))
