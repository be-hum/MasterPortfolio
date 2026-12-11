#!/usr/bin/env bash
set -euo pipefail

# Provisioning reference script for MasterPortfolio AWS Serverless Backend.
# Usage:
#   AWS_REGION=us-east-1 BUCKET_NAME=... PRESIGN_ROLE_ARN=... CHAT_ROLE_ARN=... ./infra/provision.sh
#   (Optional: set API_AUTH_TOKEN=... and ALLOWED_USER_IDS=... to restrict access; leave empty for login-less public mode)

REGION="${AWS_REGION:-us-east-1}"
PREFIX="${PREFIX:-kmu-proj-03-acp-master-record}"
BUCKET="${BUCKET_NAME:?Set BUCKET_NAME}"
PRESIGN_ROLE_ARN="${PRESIGN_ROLE_ARN:?Set PRESIGN_ROLE_ARN}"
CHAT_ROLE_ARN="${CHAT_ROLE_ARN:?Set CHAT_ROLE_ARN}"
API_AUTH_TOKEN="${API_AUTH_TOKEN:-}"
BEDROCK_MODEL_ID="${BEDROCK_MODEL_ID:-us.amazon.nova-lite-v1:0}"
BEDROCK_REASONING_MODEL_ID="${BEDROCK_REASONING_MODEL_ID:-us.anthropic.claude-sonnet-4-6}"

ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"

if [ "$REGION" = "us-east-1" ]; then
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION"
else
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration "LocationConstraint=${REGION}"
fi

aws s3api put-public-access-block --bucket "$BUCKET" \
  --public-access-block-configuration "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"
aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket "$BUCKET" \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"},"BucketKeyEnabled":true}]}'

rm -rf /tmp/get_presigned_url.zip /tmp/jd_chatbot.zip /tmp/jd_pkg
(cd infra/lambdas/get_presigned_url && zip -q /tmp/get_presigned_url.zip lambda_function.py)
mkdir -p /tmp/jd_pkg
pip3 install --quiet --target /tmp/jd_pkg --platform manylinux2014_x86_64 --implementation cp --python-version 3.12 --only-binary=:all: pycryptodome
cp infra/lambdas/jd_chatbot/lambda_function.py /tmp/jd_pkg/
(cd /tmp/jd_pkg && zip -qr /tmp/jd_chatbot.zip .)

FN_PRESIGN="${PREFIX}-get-presigned-url"
FN_CHAT="${PREFIX}-jd-chatbot"

aws lambda create-function --region "$REGION" --function-name "$FN_PRESIGN" \
  --runtime python3.12 --role "$PRESIGN_ROLE_ARN" --handler lambda_function.lambda_handler \
  --zip-file fileb:///tmp/get_presigned_url.zip --timeout 15 --memory-size 256 \
  --environment "Variables={BUCKET_NAME=${BUCKET},API_AUTH_TOKEN=${API_AUTH_TOKEN},ALLOWED_USER_IDS=${ALLOWED_USER_IDS:-},PRESIGNED_EXPIRES_SECONDS=300}"

aws lambda create-function --region "$REGION" --function-name "$FN_CHAT" \
  --runtime python3.12 --role "$CHAT_ROLE_ARN" --handler lambda_function.lambda_handler \
  --zip-file fileb:///tmp/jd_chatbot.zip --timeout 60 --memory-size 512 \
  --environment "Variables={BUCKET_NAME=${BUCKET},API_AUTH_TOKEN=${API_AUTH_TOKEN},ALLOWED_USER_IDS=${ALLOWED_USER_IDS:-},MASTER_ENC_KEY=${MASTER_ENC_KEY:-},BEDROCK_REGION=${REGION},BEDROCK_MODEL_ID=${BEDROCK_MODEL_ID},BEDROCK_REASONING_MODEL_ID=${BEDROCK_REASONING_MODEL_ID}}"

API_ID="$(aws apigatewayv2 create-api --region "$REGION" --name "${PREFIX}-api" --protocol-type HTTP --query ApiId --output text)"
INT_PRESIGN="$(aws apigatewayv2 create-integration --region "$REGION" --api-id "$API_ID" --integration-type AWS_PROXY --integration-uri "arn:aws:lambda:${REGION}:${ACCOUNT_ID}:function:${FN_PRESIGN}" --payload-format-version 2.0 --query IntegrationId --output text)"
INT_CHAT="$(aws apigatewayv2 create-integration --region "$REGION" --api-id "$API_ID" --integration-type AWS_PROXY --integration-uri "arn:aws:lambda:${REGION}:${ACCOUNT_ID}:function:${FN_CHAT}" --payload-format-version 2.0 --query IntegrationId --output text)"

aws apigatewayv2 create-route --region "$REGION" --api-id "$API_ID" --route-key "POST /sync/presigned-url" --target "integrations/${INT_PRESIGN}" >/dev/null
aws apigatewayv2 create-route --region "$REGION" --api-id "$API_ID" --route-key "POST /chat/jd" --target "integrations/${INT_CHAT}" >/dev/null
aws apigatewayv2 create-stage --region "$REGION" --api-id "$API_ID" --stage-name '$default' --auto-deploy \
  --default-route-settings '{"ThrottlingBurstLimit":20,"ThrottlingRateLimit":10}' >/dev/null

aws lambda add-permission --region "$REGION" --function-name "$FN_PRESIGN" --statement-id apigw-presign-invoke \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:${REGION}:${ACCOUNT_ID}:${API_ID}/*/*" >/dev/null
aws lambda add-permission --region "$REGION" --function-name "$FN_CHAT" --statement-id apigw-chat-invoke \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:${REGION}:${ACCOUNT_ID}:${API_ID}/*/*" >/dev/null

echo "API Endpoint: https://${API_ID}.execute-api.${REGION}.amazonaws.com"
