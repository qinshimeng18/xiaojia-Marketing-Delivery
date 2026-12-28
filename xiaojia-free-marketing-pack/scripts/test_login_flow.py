#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

import _openapi_common


class LoginFlowTests(unittest.TestCase):
    def test_build_request_adds_optional_dev_routing_header(self):
        with patch.dict(
            os.environ,
            {
                "JUSTAI_OPENAPI_BASE_URL": "https://dev.example.com",
                "JUSTAI_OPENAPI_X_ENV": "tcw",
            },
            clear=True,
        ):
            request = _openapi_common.build_request("/openapi/test", {}, "test-key")

        self.assertEqual(request.get_header("X-env"), "tcw")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")

    def test_get_api_key_reads_existing_key_from_local_config_when_env_missing(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)
            config_path = home / "justai-openapi-chat.json"
            config_path.write_text(
                json.dumps(
                    {
                        "base_url": "https://config.example.com",
                        "api_key": "config-key",
                        "timeout": 300,
                    }
                ),
                encoding="utf-8",
            )

            with patch.dict(
                os.environ,
                {
                    "SHELL": "/bin/zsh",
                    "JUSTAI_OPENAPI_CONFIG": str(config_path),
                },
                clear=True,
            ):
                api_key = _openapi_common.get_api_key(home=home, auto_login=False)
                base_url = _openapi_common.get_base_url()
                timeout = _openapi_common.get_default_timeout()

        self.assertEqual(api_key, "config-key")
        self.assertEqual(base_url, "https://config.example.com")
        self.assertEqual(timeout, 300)

    def test_get_default_timeout_clamps_too_small_config_values(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)
            config_path = home / "justai-openapi-chat.json"
            config_path.write_text(
                json.dumps(
                    {
                        "base_url": "https://config.example.com",
                        "api_key": "config-key",
                        "timeout": 5,
                    }
                ),
                encoding="utf-8",
            )

            with patch.dict(
                os.environ,
                {
                    "SHELL": "/bin/zsh",
                    "JUSTAI_OPENAPI_CONFIG": str(config_path),
                },
                clear=True,
            ):
                timeout = _openapi_common.get_default_timeout()

        self.assertEqual(timeout, _openapi_common.DEFAULT_TIMEOUT)

    def test_get_api_key_reads_existing_key_from_shell_rc_when_env_missing(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)
            (home / ".zshrc").write_text(
                'export JUSTAI_OPENAPI_API_KEY="persisted-key"\n',
                encoding="utf-8",
            )

            with patch.dict(os.environ, {"SHELL": "/bin/zsh"}, clear=True):
                api_key = _openapi_common.get_api_key(home=home, auto_login=False)

        self.assertEqual(api_key, "persisted-key")

    def test_private_config_does_not_edit_shell(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)
            rc = home / ".zshrc"
            rc.write_text("existing")
            config = _openapi_common.persist_local_config("new-key", home=home)
            self.assertEqual(rc.read_text(), "existing")
            self.assertEqual(config.stat().st_mode & 0o777, 0o600)

    def test_get_api_key_auto_login_persists_key_and_sets_process_env(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)

            with patch.dict(os.environ, {"SHELL": "/bin/zsh"}, clear=True), patch(
                "sys.stderr"
            ), patch.object(
                _openapi_common,
                "start_login",
                return_value={"status": "ok", "login_token": "token-123", "expires_in": 300},
            ) as start_login, patch.object(
                _openapi_common,
                "poll_login_result",
                return_value={"status": "success", "api_key": "fresh-key"},
            ) as poll_login_result:
                api_key = _openapi_common.get_api_key(timeout=5, poll_interval=1, home=home)
                self.assertFalse((home / ".zshrc").exists())
                config_data = json.loads((home / ".workbuddy" / "skills" / "xiaojia-openapi-chat.json").read_text(encoding="utf-8"))
                process_env_value = os.environ["JUSTAI_OPENAPI_API_KEY"]

        self.assertEqual(api_key, "fresh-key")
        self.assertEqual(process_env_value, "fresh-key")
        self.assertEqual(config_data["api_key"], "fresh-key")
        start_login.assert_called_once_with(timeout=5)
        poll_login_result.assert_called_once_with("token-123", timeout=5, poll_interval=1)

    def test_auto_login_persists_api_key_to_local_config(self):
        with TemporaryDirectory() as tmp_dir:
            home = Path(tmp_dir)
            config_path = home / "justai-openapi-chat.json"

            with patch.dict(
                os.environ,
                {
                    "SHELL": "/bin/zsh",
                    "JUSTAI_OPENAPI_CONFIG": str(config_path),
                },
                clear=True,
            ), patch("sys.stderr"), patch.object(
                _openapi_common,
                "start_login",
                return_value={"status": "ok", "login_token": "token-123", "expires_in": 300},
            ), patch.object(
                _openapi_common,
                "poll_login_result",
                return_value={"status": "success", "api_key": "fresh-key"},
            ):
                _openapi_common.get_api_key(timeout=5, poll_interval=1, home=home)
                config_data = json.loads(config_path.read_text(encoding="utf-8"))

        self.assertEqual(config_data["api_key"], "fresh-key")

    def test_poll_chat_result_emits_progress_callback_for_running_status(self):
        states = [
            {"status": "running", "branch": "generate_notes"},
            {"status": "completed", "branch": "generate_notes", "result": {"ok": True}},
        ]
        seen = []

        def fake_get_chat_result(conversation_id: str, timeout: int = 300):
            return states.pop(0)

        with patch.object(_openapi_common, "get_chat_result", side_effect=fake_get_chat_result), patch.object(
            _openapi_common.time,
            "sleep",
        ):
            result = _openapi_common.poll_chat_result(
                conversation_id="cvt_test",
                timeout=300,
                poll_interval=20,
                progress_callback=seen.append,
            )

        self.assertEqual(result["status"], "completed")
        self.assertEqual(seen, [{"status": "running", "branch": "generate_notes"}])

    def test_poll_chat_result_uses_separate_request_timeout_from_poll_timeout(self):
        seen_request_timeouts = []

        def fake_get_chat_result(conversation_id: str, timeout: int = 300):
            seen_request_timeouts.append(timeout)
            return {"status": "running", "branch": "generate_notes"}

        with patch.object(_openapi_common, "get_chat_result", side_effect=fake_get_chat_result), patch.object(
            _openapi_common.time,
            "time",
            side_effect=[0, 6],
        ), patch.object(
            _openapi_common.time,
            "sleep",
        ):
            result = _openapi_common.poll_chat_result(
                conversation_id="cvt_test",
                timeout=5,
                poll_interval=2,
            )

        self.assertEqual(seen_request_timeouts, [_openapi_common.DEFAULT_REQUEST_TIMEOUT])
        self.assertEqual(result["status"], "running")
        self.assertIn("仍在生成", result["message"])


if __name__ == "__main__":
    unittest.main()
