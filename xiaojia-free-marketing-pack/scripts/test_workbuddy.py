import io
import json
import os
from contextlib import redirect_stderr, redirect_stdout
from http.client import IncompleteRead
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import _common as free
import _openapi_common as api
import generate_image
import login
import scheduled_tasks
import upload_image


class WorkBuddyTests(unittest.TestCase):
    def run_unknown(self, module, argv, error):
        with patch.dict(os.environ, {"JUSTAI_OPENAPI_API_KEY": "test"}, clear=True), \
                patch("sys.argv", argv), patch("urllib.request.urlopen", side_effect=error) as send, \
                redirect_stdout(io.StringIO()) as output:
            self.assertEqual(module.main(), 2)
        send.assert_called_once()
        result = json.loads(output.getvalue())
        self.assertEqual(result["submission_status"], "unknown")
        self.assertEqual(result["status"], "pending")
        return result, json.loads(send.call_args.args[0].data)

    def test_image_unknown_keeps_generated_key_and_original_urls(self):
        errors = [TimeoutError(), URLError("offline"), ConnectionResetError(), IncompleteRead(b""),
                  *[HTTPError("https://example.org", code, "", {}, None) for code in (502, 503, 504)]]
        for error in errors:
            with self.subTest(error=error):
                result, payload = self.run_unknown(generate_image, [
                    "generate_image", "--prompt", "云", "--image-url", "https://example.org/a.png"
                ], error)
                self.assertTrue(payload["idempotency_key"])
                self.assertEqual(result["idempotency_key"], payload["idempotency_key"])
                self.assertEqual(result["image_urls"], payload["image_urls"])
                self.assertIn("复用", result["message"])

    def test_image_unknown_keeps_explicit_key(self):
        result, _ = self.run_unknown(generate_image, [
            "generate_image", "--prompt", "云", "--idempotency-key", "original"
        ], TimeoutError())
        self.assertEqual(result["idempotency_key"], "original")

    def test_resume_requires_consent(self):
        with patch("sys.argv", ["tasks", "resume", "a"]), patch("scheduled_tasks.get_api_key") as key, \
                redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            scheduled_tasks.main()
        key.assert_not_called()

    def test_task_write_unknown_only_recommends_detail(self):
        for operation in ("pause", "resume", "delete"):
            for error in (TimeoutError(), HTTPError("https://example.org", 503, "", {}, None)):
                result, _ = self.run_unknown(scheduled_tasks, ["tasks", operation, "a", "--confirm"], error)
                self.assertEqual(result["task_id"], "a")
                self.assertIn("detail a", result["message"])

    def test_cos_timeout_reports_upload_id_and_uses_separate_budget(self):
        issued = {"status": "ok", "upload_url": "https://example.org/secret",
                  "upload_id": "sample", "headers": {}}
        data = b"x" * 262144
        with patch.object(api, "read_local_image_file", return_value=(Path("ref.png"), data, "image/png")), \
                patch.object(api, "get_api_key", return_value="test"), patch.object(api, "open_json", return_value=issued), \
                patch("urllib.request.urlopen", side_effect=TimeoutError()) as put, self.assertRaises(SystemExit) as exc:
            api.openapi_upload_image("ref.png", timeout=2)
        self.assertEqual(put.call_args.kwargs["timeout"], 151)
        self.assertIn("upload_id=sample", str(exc.exception))
        self.assertNotIn("secret", str(exc.exception))

    def test_rate_limit_has_no_retry(self):
        for module in (api, free):
            error = HTTPError("https://example.org", 429, "", {"Retry-After": "31"}, None)
            with patch("urllib.request.urlopen", side_effect=error) as send, self.assertRaisesRegex(SystemExit, "31 秒.*不要自动重试"):
                module.open_json(None, timeout=2)
            send.assert_called_once()

    def test_upgrade_uses_current_version_without_replacing_client(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(free, "load_config", return_value={
            "pack_version": "1.1.1", "client_id": "existing"
        }):
            req = free.build_request("/test", {})
            self.assertEqual(req.get_header("X-xiaojia-pack-version"), "1.2.0")
            self.assertEqual(req.get_header("X-xiaojia-client-id"), "existing")
            os.environ[free.PACK_VERSION_ENV_NAME] = "override"
            self.assertEqual(free.get_pack_version(), "override")

    def test_explicit_file_flag_and_legacy_login_message(self):
        with TemporaryDirectory() as tmp, patch("sys.argv", ["upload", "--file", tmp]), self.assertRaisesRegex(SystemExit, "--file"):
            upload_image.main()
        with patch("sys.argv", ["login", "status", "--login-token", "redacted"]), \
                redirect_stderr(io.StringIO()) as err, self.assertRaises(SystemExit):
            login.main()
        self.assertNotIn("redacted", err.getvalue())
        self.assertIn("login.py start", err.getvalue())

    def test_routing_and_approval_rules(self):
        root = Path(__file__).resolve().parents[1]
        skill = (root / "SKILL.md").read_text()
        anchors, rule = skill.split("nameAnchors:")[1].split("rule:", 1)
        for term in ("PPT", "网页", "科普视频", "定时任务", "幻灯片", "活动页", "讲解视频"):
            self.assertNotIn(term, anchors)
            self.assertIn(term, rule.splitlines()[0])
        for text in [skill, (root / "references/openapi-workflow.md").read_text()]:
            self.assertIn("无需再次确认", text)
            self.assertIn("批量生成多张图片或恢复定时任务", text)
