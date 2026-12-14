#!/bin/bash
# Write apps/cori.data.verse/amplify_outputs.json for one cori.agent backend environment,
# trimmed for a public static site. Generated fresh with `npx ampx`; never committed
# (root .gitignore: amplify_outputs*).
#
#   scripts/outputs.sh development   Amplify app d2evzjp3qvvhlx, branch development
#   scripts/outputs.sh sandbox       John's sandbox stack
#
# Keeps only what the console needs in the browser: auth (Cognito ids), storage
# (bucket for the file browser), data without api_key (Homer's AppSync, signed in
# with the user pool) and custom.agentApi.url. Drops secret ARNs, lookup commands,
# cluster and stack names, and any API key.
set -euo pipefail
cd "$(dirname "$0")/.."
env_name=${1:?usage: scripts/outputs.sh development|sandbox}
case "$env_name" in
  development) target=(--app-id d2evzjp3qvvhlx --branch development)
               default_agent=https://agent-development.ruralinnovation.us ;;
  sandbox)     target=(--stack amplify-coriagent-johnhall-sandbox-2f6e6b68d3)
               default_agent=https://agent-sandbox-johnhall.ruralinnovation.us ;;
  *) echo "unknown environment: $env_name" >&2; exit 1 ;;
esac
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(cd ../.. && npx ampx generate outputs "${target[@]}" --out-dir "$tmp" --format json >/dev/null)
# The development agent runs on GCP, so the AWS development stack's outputs carry
# no custom.agentApi; fall back to the environment's known agent host. AGENT_API_URL
# overrides both.
jq --arg fallback "${AGENT_API_URL:-$default_agent}" --arg override "${AGENT_API_URL:-}" \
  '{version, auth, storage, data: (.data | del(.api_key)),
    custom: {agentApi: {url: (if $override != "" then $override else (.custom.agentApi.url // $fallback) end)}}}' \
  "$tmp/amplify_outputs.json" > amplify_outputs.json
echo "amplify_outputs.json ($env_name): pool $(jq -r .auth.user_pool_id amplify_outputs.json), agent $(jq -r .custom.agentApi.url amplify_outputs.json)"
