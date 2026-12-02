import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import boto3
from botocore.exceptions import ClientError

try:
    from Crypto.Cipher import AES
except ImportError:
    AES = None

BUCKET_NAME = os.environ["BUCKET_NAME"]
API_AUTH_TOKEN = os.environ.get("API_AUTH_TOKEN", "")
ALLOWED_USER_IDS = {u.strip() for u in os.environ.get("ALLOWED_USER_IDS", "").split(",") if u.strip()}
MASTER_ENC_KEY = os.environ.get("MASTER_ENC_KEY", "")
BEDROCK_REGION = os.environ.get("BEDROCK_REGION", os.environ.get("AWS_REGION", "us-east-1"))
DEFAULT_MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "us.amazon.nova-lite-v1:0")
REASONING_MODEL_ID = os.environ.get("BEDROCK_REASONING_MODEL_ID", "us.anthropic.claude-sonnet-4-6")
MAX_TOKENS = int(os.environ.get("BEDROCK_MAX_TOKENS", "4096"))
TEMPERATURE = float(os.environ.get("BEDROCK_TEMPERATURE", "0.3"))
MAX_MASTER_BYTES = int(os.environ.get("MAX_MASTER_BYTES", "524288"))
USER_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")

SYSTEM_PROMPT = """당신은 커리어 코치이자 채용 공고(JD) 분석 전문가입니다.
아래 제공되는 사용자의 Master Record(JSON)에 담긴 경험·역할·기술·성과·STAR 근거만을 사실 기반으로 활용하여 답변하세요.
Master Record에 없는 경험이나 수치를 절대 지어내지 마세요.

사용자가 채용 공고(JD)를 처음 입력하면 반드시 다음 3가지 섹션으로 체계적으로 답변하세요:
1. **핵심 요구 역량 추출**: JD에서 요구하는 필수 역량, 우대 사항, 핵심 기술 스택 및 도메인 역량 정리
2. **Master Record 매칭 경험 및 STAR 근거**: 요구 역량별로 Master Record 내 가장 부합하는 경험 카드를 매칭하고 Situation / Task / Action / Result(STAR)와 정량 성과 근거 제시 (부족한 역량이 있다면 솔직히 Gap으로 명시)
3. **맞춤형 자기소개서 초안 및 압박 면접 예상 질문**: 매칭된 경험을 녹인 지원동기/직무역량 자기소개서 초안과, 면접관이 파고들 압박 면접 예상 질문 3~5개 및 답변 전략 제시

후속 질문이 이어지면 위 분석과 Master Record를 일관되게 참조하여 구체적으로 답변하세요."""

_s3 = boto3.client("s3")
_bedrock = boto3.client("bedrock-runtime", region_name=BEDROCK_REGION)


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


def _parse_body(event: dict) -> dict:
    if isinstance(event.get("body"), str) and event["body"].strip():
        return json.loads(event["body"])
    if isinstance(event.get("body"), dict):
        return event["body"]
    if "user_id" in event:
        return event
    return {}


def validate_user_id(user_id: object) -> str | None:
    if not isinstance(user_id, str) or ".." in user_id or not USER_ID_RE.match(user_id):
        return None
    return user_id


def _normalize_aes_key(raw_key: str) -> bytes:
    trimmed = raw_key.strip()
    if re.fullmatch(r"[0-9a-fA-F]{64}", trimmed):
        return bytes.fromhex(trimmed)
    try:
        decoded = base64.b64decode(trimmed, validate=True)
        if len(decoded) == 32:
            return decoded
    except (binascii.Error, ValueError):
        pass
    return hashlib.sha256(trimmed.encode("utf-8")).digest()


def _decrypt_if_needed(raw_text: str, expected_user_id: str) -> str:
    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError:
        return raw_text
    if not isinstance(parsed, dict) or parsed.get("mp_enc") != 1:
        return raw_text
    if parsed.get("alg") != "AES-256-GCM":
        raise ValueError(f"Unsupported encryption algorithm: {parsed.get('alg')}")
    if parsed.get("user_id") != expected_user_id:
        raise ValueError("Encrypted Master Record user_id mismatch")
    if not MASTER_ENC_KEY:
        raise ValueError("Encrypted Master Record requires MASTER_ENC_KEY on Lambda")
    if AES is None:
        raise ValueError("AES-GCM cipher dependency is not available in Lambda package")
    key = _normalize_aes_key(MASTER_ENC_KEY)
    iv = base64.b64decode(parsed["iv"], validate=True)
    tag = base64.b64decode(parsed["tag"], validate=True)
    ciphertext = base64.b64decode(parsed["ciphertext"], validate=True)
    cipher = AES.new(key, AES.MODE_GCM, nonce=iv)
    cipher.update(f"master-record:v1:{expected_user_id}".encode("utf-8"))
    return cipher.decrypt_and_verify(ciphertext, tag).decode("utf-8")


def _load_master_record(user_id: str) -> str:
    key = f"users/{user_id}/master-record.json"
    obj = _s3.get_object(Bucket=BUCKET_NAME, Key=key)
    raw = obj["Body"].read(MAX_MASTER_BYTES + 1)
    if len(raw) > MAX_MASTER_BYTES:
        raise ValueError(f"Master Record exceeds maximum allowed size ({MAX_MASTER_BYTES} bytes)")
    return _decrypt_if_needed(raw.decode("utf-8"), user_id)


def _build_messages(params: dict) -> list[dict]:
    history = params.get("messages")
    jd_text = params.get("jd_text")
    question = params.get("question")

    msgs: list[dict] = []
    if isinstance(history, list):
        for m in history:
            if not isinstance(m, dict):
                continue
            role = m.get("role")
            text = m.get("text")
            if role in ("user", "assistant") and isinstance(text, str) and text.strip():
                msgs.append({"role": role, "content": [{"text": text.strip()}]})

    turn_parts: list[str] = []
    if isinstance(jd_text, str) and jd_text.strip():
        turn_parts.append(f"[채용 공고(JD)]\n{jd_text.strip()}")
    if isinstance(question, str) and question.strip():
        turn_parts.append(question.strip())

    if turn_parts:
        msgs.append({"role": "user", "content": [{"text": "\n\n".join(turn_parts)}]})

    return msgs


def _select_model(params: dict) -> str:
    mode = params.get("mode")
    if mode == "reasoning":
        return REASONING_MODEL_ID
    return DEFAULT_MODEL_ID


def _call_converse(model_id: str, master_record_str: str, user_id: str, messages: list[dict]):
    system_with_cache = [
        {"text": SYSTEM_PROMPT},
        {"text": f"<master_record user_id=\"{user_id}\">\n{master_record_str}\n</master_record>"},
        {"cachePoint": {"type": "default"}},
    ]
    inference_config = {"maxTokens": MAX_TOKENS, "temperature": TEMPERATURE}

    try:
        resp = _bedrock.converse(
            modelId=model_id,
            system=system_with_cache,
            messages=messages,
            inferenceConfig=inference_config,
        )
        return resp, True
    except ClientError as e:
        err_code = e.response.get("Error", {}).get("Code", "")
        err_msg = e.response.get("Error", {}).get("Message", "")
        if err_code == "ValidationException" and "cache" in err_msg.lower():
            system_no_cache = [
                {"text": SYSTEM_PROMPT},
                {"text": f"<master_record user_id=\"{user_id}\">\n{master_record_str}\n</master_record>"},
            ]
            resp = _bedrock.converse(
                modelId=model_id,
                system=system_no_cache,
                messages=messages,
                inferenceConfig=inference_config,
            )
            return resp, False
        raise


def lambda_handler(event, context):
    if not _authorize(event):
        return _response(401, {"error": "Unauthorized: invalid or missing API key"})

    try:
        params = _parse_body(event)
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

    messages = _build_messages(params)
    if not messages or messages[-1]["role"] != "user":
        return _response(400, {"error": "Provide jd_text, question, or messages ending with a user message"})

    try:
        master_record_str = _load_master_record(user_id)
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code", "")
        if code in ("NoSuchKey", "404"):
            return _response(
                404,
                {"error": f"Master Record not found in S3 for user '{user_id}'. Sync/upload first."},
            )
        raise
    except ValueError as e:
        return _response(413, {"error": str(e)})

    model_id = _select_model(params)
    try:
        resp, cache_point_enabled = _call_converse(model_id, master_record_str, user_id, messages)
    except ClientError as e:
        err = e.response.get("Error", {})
        return _response(
            502,
            {
                "error": "Bedrock invocation failed",
                "code": err.get("Code", "Unknown"),
                "detail": err.get("Message", str(e)),
                "model_id": model_id,
            },
        )

    content_blocks = resp.get("output", {}).get("message", {}).get("content", [])
    reply_text = "\n".join(b["text"] for b in content_blocks if isinstance(b, dict) and "text" in b)
    usage = resp.get("usage", {})

    return _response(
        200,
        {
            "reply": reply_text,
            "model_id": model_id,
            "cache_point_enabled": cache_point_enabled,
            "stop_reason": resp.get("stopReason"),
            "usage": {
                "inputTokens": usage.get("inputTokens", 0),
                "outputTokens": usage.get("outputTokens", 0),
                "totalTokens": usage.get("totalTokens", 0),
                "cacheReadInputTokens": usage.get("cacheReadInputTokens", 0),
                "cacheWriteInputTokens": usage.get("cacheWriteInputTokens", 0),
            },
        },
    )
