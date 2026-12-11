#!/usr/bin/env bash
set -euo pipefail

# Configure existing MasterPortfolio AWS Lambda functions for login-less public client access
# with per-user anonymous user_id isolation (no API_AUTH_TOKEN / ALLOWED_USER_IDS gate).
#
# Usage:
#   aws login
#   ./infra/configure-public.sh

REGION="${AWS_REGION:-us-east-1}"
PREFIX="${PREFIX:-kmu-proj-03-acp-master-record}"
FN_PRESIGN="${PREFIX}-get-presigned-url"
FN_CHAT="${PREFIX}-jd-chatbot"

if ! aws sts get-caller-identity >/dev/null 2>&1; then
  echo "AWS CLI 인증이 필요합니다. 먼저 'aws login'을 실행한 뒤 다시 시도하세요." >&2
  exit 1
fi

update_lambda_env() {
  local fn="$1"
  echo "Updating Lambda environment variables: ${fn} (${REGION})"
  local cur_json new_env
  cur_json="$(aws lambda get-function-configuration --region "$REGION" --function-name "$fn" --query 'Environment.Variables' --output json)"
  new_env="$(python3 -c '
import json, sys
env = json.loads(sys.argv[1]) or {}
env["API_AUTH_TOKEN"] = ""
env["ALLOWED_USER_IDS"] = ""
if "MASTER_ENC_KEY" in env:
    env["MASTER_ENC_KEY"] = ""
print(json.dumps({"Variables": env}, ensure_ascii=False))
' "$cur_json")"
  aws lambda update-function-configuration --region "$REGION" --function-name "$fn" --environment "$new_env" >/dev/null
  aws lambda wait function-updated-v2 --region "$REGION" --function-name "$fn"
  echo "  -> Updated ${fn}"
}

update_lambda_env "$FN_PRESIGN"
update_lambda_env "$FN_CHAT"

API_ENDPOINT="$(aws apigatewayv2 get-apis --region "$REGION" --query "Items[?Name=='${PREFIX}-api'].ApiEndpoint | [0]" --output text || true)"
if [ -n "${API_ENDPOINT}" ] && [ "${API_ENDPOINT}" != "None" ]; then
  echo "Verifying login-less Presigned URL endpoint: ${API_ENDPOINT}/sync/presigned-url"
  curl -fsS -X POST "${API_ENDPOINT}/sync/presigned-url" \
    -H "Content-Type: application/json" \
    -d '{"user_id":"u-healthcheck0001","action":"upload"}' | python3 -c '
import json, sys
d = json.load(sys.stdin)
assert "url" in d and d["key"] == "users/u-healthcheck0001/master-record.json", d
print("  -> OK! Public anonymous presigned URL issued:", d["key"])
'
fi

echo "Done. Real users can now use S3 Sync and JD Chatbot without AWS login."
