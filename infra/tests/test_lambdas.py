import importlib.util
import io
import json
import os
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]


class FakeClientError(Exception):
    def __init__(self, error_response=None, operation_name="op"):
        super().__init__(str(error_response))
        self.response = error_response or {}


def load_lambda(name: str, env_overrides: dict[str, str]):
    path = ROOT / "lambdas" / name / "lambda_function.py"
    fake_boto3 = types.ModuleType("boto3")
    fake_boto3.client = MagicMock(side_effect=lambda *a, **kw: MagicMock())
    fake_botocore = types.ModuleType("botocore")
    fake_botocore_config = types.ModuleType("botocore.config")
    fake_botocore_config.Config = MagicMock()
    fake_botocore_exc = types.ModuleType("botocore.exceptions")
    fake_botocore_exc.ClientError = FakeClientError

    with patch.dict(
        sys.modules,
        {
            "boto3": fake_boto3,
            "botocore": fake_botocore,
            "botocore.config": fake_botocore_config,
            "botocore.exceptions": fake_botocore_exc,
        },
    ):
        with patch.dict(os.environ, env_overrides, clear=False):
            spec = importlib.util.spec_from_file_location(f"lambda_{name}", path)
            mod = importlib.util.module_from_spec(spec)
            assert spec and spec.loader
            spec.loader.exec_module(mod)
            return mod


class TestLambdasPublicMode(unittest.TestCase):
    def test_presign_allows_anonymous_user_when_auth_empty(self):
        mod = load_lambda(
            "get_presigned_url",
            {"BUCKET_NAME": "test-bucket", "API_AUTH_TOKEN": "", "ALLOWED_USER_IDS": ""},
        )
        mod._s3.generate_presigned_url.return_value = "https://s3.example.com/signed"
        resp = mod.lambda_handler(
            {"body": json.dumps({"user_id": "u-abcdef1234567890", "action": "upload"})},
            None,
        )
        self.assertEqual(resp["statusCode"], 200)
        body = json.loads(resp["body"])
        self.assertEqual(body["key"], "users/u-abcdef1234567890/master-record.json")
        self.assertEqual(body["method"], "PUT")

    def test_presign_rejects_path_traversal(self):
        mod = load_lambda(
            "get_presigned_url",
            {"BUCKET_NAME": "test-bucket", "API_AUTH_TOKEN": "", "ALLOWED_USER_IDS": ""},
        )
        resp = mod.lambda_handler(
            {"body": json.dumps({"user_id": "../other", "action": "download"})},
            None,
        )
        self.assertEqual(resp["statusCode"], 400)

    def test_jd_chatbot_anonymous_plain_json(self):
        mod = load_lambda(
            "jd_chatbot",
            {
                "BUCKET_NAME": "test-bucket",
                "API_AUTH_TOKEN": "",
                "ALLOWED_USER_IDS": "",
                "MASTER_ENC_KEY": "",
            },
        )
        mod._s3.get_object.return_value = {
            "Body": io.BytesIO(json.dumps({"schema_version": 1, "total_experiences": 1, "groups": []}).encode("utf-8"))
        }
        mod._bedrock.converse.return_value = {
            "output": {"message": {"content": [{"text": "분석 완료"}]}},
            "stopReason": "end_turn",
            "usage": {"inputTokens": 10, "outputTokens": 20, "totalTokens": 30, "cacheWriteInputTokens": 100, "cacheReadInputTokens": 0},
        }
        resp = mod.lambda_handler(
            {"body": json.dumps({"user_id": "u-abcdef1234567890", "jd_text": "백엔드 채용"})},
            None,
        )
        self.assertEqual(resp["statusCode"], 200)
        body = json.loads(resp["body"])
        self.assertEqual(body["reply"], "분석 완료")
        self.assertEqual(body["cache_point_enabled"], True)


if __name__ == "__main__":
    unittest.main()
