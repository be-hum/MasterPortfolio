import hmac
import json
import os
import re
import boto3
from botocore.config import Config

BUCKET_NAME = os.environ["BUCKET_NAME"]
API_AUTH_TOKEN = os.environ.get("API_AUTH_TOKEN", "")
ALLOWED_USER_IDS = {u.strip() for u in os.environ.get("ALLOWED_USER_IDS", "").split(",") if u.strip()}
URL_EXPIRES_SECONDS = int(os.environ.get("PRESIGNED_EXPIRES_SECONDS", "300"))
USER_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")

_s3 = boto3.client("s3", config=Config(signature_version="s3v4"))


def _response(status: int, body: dict) -> dict:
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(body, ensure_ascii=False),
    }


def _header(event: dict, name: str) -> str:
    headers = event.get("headers") or {}
    target = name.lower()
    for k, v in headers.items():
        if isinstance(k, str) and k.lower() == target and isinstance(v, str):
            return v
    return ""


def _authorize(event: dict) -> bool:
    if not API_AUTH_TOKEN:
        return True
    token = _header(event, "x-api-key")
    if not token:
        auth = _header(event, "authorization")
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
    return bool(token) and hmac.compare_digest(token, API_AUTH_TOKEN)


def _parse_params(event: dict) -> dict:
    if isinstance(event.get("body"), str) and event["body"].strip():
        return json.loads(event["body"])
    if isinstance(event.get("body"), dict):
        return event["body"]
    if event.get("queryStringParameters"):
        return dict(event["queryStringParameters"])
    if "user_id" in event or "action" in event:
        return event
    return {}


def validate_user_id(user_id: object) -> str | None:
    if not isinstance(user_id, str) or ".." in user_id or not USER_ID_RE.match(user_id):
        return None
    return user_id


def lambda_handler(event, context):
    if not _authorize(event):
        return _response(401, {"error": "Unauthorized: invalid or missing API key"})

    try:
        params = _parse_params(event)
    except json.JSONDecodeError:
        return _response(400, {"error": "Invalid JSON body"})

    if not isinstance(params, dict):
        return _response(400, {"error": "Request payload must be a JSON object"})

    user_id = validate_user_id(params.get("user_id"))
    if not user_id:
        return _response(
            400,
            {"error": "Invalid user_id (allowed: 1-64 chars of [a-zA-Z0-9._-], no '..')"},
        )
    if ALLOWED_USER_IDS and user_id not in ALLOWED_USER_IDS:
        return _response(403, {"error": f"Forbidden: user_id '{user_id}' is not authorized"})

    action = params.get("action")
    if action not in ("upload", "download"):
        return _response(400, {"error": "Invalid action (must be 'upload' or 'download')"})

    key = f"users/{user_id}/master-record.json"
    if action == "upload":
        url = _s3.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": BUCKET_NAME,
                "Key": key,
                "ContentType": "application/json",
            },
            ExpiresIn=URL_EXPIRES_SECONDS,
            HttpMethod="PUT",
        )
        method = "PUT"
    else:
        url = _s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": BUCKET_NAME, "Key": key},
            ExpiresIn=URL_EXPIRES_SECONDS,
            HttpMethod="GET",
        )
        method = "GET"

    return _response(
        200,
        {
            "url": url,
            "method": method,
            "bucket": BUCKET_NAME,
            "key": key,
            "expiresIn": URL_EXPIRES_SECONDS,
        },
    )
