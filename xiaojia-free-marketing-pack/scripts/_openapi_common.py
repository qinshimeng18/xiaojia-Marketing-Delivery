#!/usr/bin/env python3
import json
import os
import stat
from pathlib import Path
import re
import sys
import time
from http.client import IncompleteRead
import tempfile
import urllib.error
import urllib.request

from _rate_limit import rate_limit_message


DEFAULT_TIMEOUT = 300
DEFAULT_REQUEST_TIMEOUT = 10
DEFAULT_BASE_URL = "https://justailab.com"
IMAGE_UPLOAD_ALLOWED_CONTENT_TYPES = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
}
IMAGE_UPLOAD_MAX_BYTES = 10 * 1024 * 1024
DEFAULT_LOGIN_POLL_INTERVAL = 2
MARKETING_PAYMENT_URL = "https://justailab.com/pages/agent/preview"
API_KEY_ENV_NAME = "JUSTAI_OPENAPI_API_KEY"
BASE_URL_ENV_NAME = "JUSTAI_OPENAPI_BASE_URL"
TIMEOUT_ENV_NAME = "JUSTAI_OPENAPI_TIMEOUT"
X_ENV_ENV_NAME = "JUSTAI_OPENAPI_X_ENV"
DEFAULT_CONFIG_FILE_NAMES = (
    "~/.workbuddy/skills/xiaojia-openapi-chat.json",
    "~/.codex/justai-openapi-chat.json",
    "~/.claude/justai-openapi-chat.json",
)
API_KEY_EXPORT_RE = re.compile(
    rf'^\s*export\s+{API_KEY_ENV_NAME}=(?P<quote>["\']?)(?P<value>.*?)(?P=quote)\s*$'
)

def _candidate_config_paths(home: Path | None = None) -> list[Path]:
    paths = []
    explicit_path = os.environ.get("JUSTAI_OPENAPI_CONFIG", "").strip()
    if explicit_path:
        if explicit_path.startswith("~/") and home is not None:
            paths.append(_get_home(home) / explicit_path[2:])
        else:
            paths.append(Path(explicit_path).expanduser())

    home_dir = _get_home(home)
    for raw_path in DEFAULT_CONFIG_FILE_NAMES:
        if raw_path.startswith("~/"):
            path = home_dir / raw_path[2:]
        else:
            path = Path(raw_path)
            if not path.is_absolute():
                path = home_dir / path
        paths.append(path)
    return paths


def _load_local_config(home: Path | None = None) -> tuple[dict, Path | None]:
    for path in _candidate_config_paths(home=home):
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise SystemExit(f"Failed to read local config: {path} ({exc})")
        if isinstance(data, dict):
            return data, path
    return {}, None


def _resolve_value(
    env_name: str,
    config_key: str,
    home: Path | None = None,
    default: str = "",
) -> str:
    env_value = os.environ.get(env_name, "").strip()
    if env_value:
        return env_value

    config, _ = _load_local_config(home=home)
    config_value = str(config.get(config_key, "") or "").strip()
    if config_value:
        return config_value

    return default


def get_base_url() -> str:
    return _resolve_value(BASE_URL_ENV_NAME, "base_url", default=DEFAULT_BASE_URL).rstrip("/")


def get_x_env() -> str:
    """Return the optional domestic development routing value."""
    return _resolve_value(X_ENV_ENV_NAME, "x_env")


def get_default_timeout(home: Path | None = None) -> int:
    raw_value = _resolve_value(TIMEOUT_ENV_NAME, "timeout", home=home, default=str(DEFAULT_TIMEOUT))
    try:
        value = int(raw_value)
    except ValueError as exc:
        raise SystemExit(f"{TIMEOUT_ENV_NAME} must be an integer.") from exc
    return max(value, DEFAULT_TIMEOUT)


def _get_shell_name(shell_env: str | None = None) -> str:
    shell_value = (shell_env or os.environ.get("SHELL", "")).strip()
    return Path(shell_value).name


def _get_home(home: Path | None = None) -> Path:
    return home if home is not None else Path.home()


def _get_shell_rc_candidates(shell_env: str | None = None, home: Path | None = None) -> list[Path]:
    shell_name = _get_shell_name(shell_env)
    home_dir = _get_home(home)

    if shell_name == "zsh":
        filenames = [".zshrc", ".bashrc", ".profile"]
    elif shell_name in {"bash", "sh"}:
        filenames = [".bashrc", ".profile", ".zshrc"]
    else:
        filenames = [".profile", ".zshrc", ".bashrc"]

    return [home_dir / filename for filename in filenames]


def _read_api_key_from_shell_rc(shell_env: str | None = None, home: Path | None = None) -> str:
    for rc_path in _get_shell_rc_candidates(shell_env=shell_env, home=home):
        if not rc_path.exists():
            continue
        lines = rc_path.read_text(encoding="utf-8").splitlines()
        for line in reversed(lines):
            match = API_KEY_EXPORT_RE.match(line)
            if match:
                return match.group("value").strip()
    return ""


def persist_local_config(
    api_key: str,
    base_url: str | None = None,
    timeout: int | None = None,
    home: Path | None = None,
) -> Path:
    path = _candidate_config_paths(home=home)[0]

    existing_config, _ = _load_local_config(home=home)
    config = dict(existing_config)
    config["api_key"] = api_key
    config["base_url"] = (base_url or get_base_url()).rstrip("/")
    if timeout is not None:
        config["timeout"] = max(int(timeout), DEFAULT_TIMEOUT)
    elif "timeout" not in config:
        config["timeout"] = DEFAULT_TIMEOUT

    write_private_json(path, config)
    return path


def write_private_json(path, data):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False, encoding="utf-8") as tmp:
        try:
            json.dump(data, tmp, ensure_ascii=False)
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def start_login(timeout: int = DEFAULT_TIMEOUT) -> dict:
    request = build_request("/openapi/auth/login/start", {}, api_key="")
    return open_json(request, timeout=timeout)


def get_login_result(login_token: str, timeout: int = DEFAULT_TIMEOUT) -> dict:
    request = build_request(
        "/openapi/auth/login/result",
        {"login_token": login_token},
        api_key="",
    )
    return open_json(request, timeout=timeout)


def poll_login_result(
    login_token: str,
    timeout: int = DEFAULT_TIMEOUT,
    poll_interval: int = DEFAULT_LOGIN_POLL_INTERVAL,
) -> dict:
    start_time = time.time()
    while True:
        result = get_login_result(login_token=login_token, timeout=timeout)
        status = result.get("status", "")
        if status in {"success", "failed"}:
            return result
        if time.time() - start_time >= timeout:
            result.setdefault("status", "failed")
            result.setdefault("message", "Polling timed out before login completed.")
            return result
        time.sleep(max(poll_interval, 1))


def get_api_key(
    timeout: int = DEFAULT_TIMEOUT,
    poll_interval: int = DEFAULT_LOGIN_POLL_INTERVAL,
    shell_env: str | None = None,
    home: Path | None = None,
    auto_login: bool = True,
) -> str:
    env_value = os.environ.get(API_KEY_ENV_NAME, "").strip()
    if env_value:
        return env_value

    config, _ = _load_local_config(home=home)
    config_value = str(config.get("api_key", "") or "").strip()
    target = os.environ.get(BASE_URL_ENV_NAME, "").strip().rstrip("/")
    origin = (config.get("base_url") or DEFAULT_BASE_URL).strip().rstrip("/")
    if config_value:
        if target and origin != target:
            raise SystemExit("服务地址与保存的登录凭据不匹配，请重新登录。")
        return config_value

    persisted_value = ""
    if (target or origin) == DEFAULT_BASE_URL:
        persisted_value = _read_api_key_from_shell_rc(shell_env=shell_env, home=home)
    if persisted_value:
        persist_local_config(
            api_key=persisted_value,
            timeout=timeout,
            home=home,
        )
        return persisted_value

    if not auto_login:
        checked_paths = ", ".join(str(path) for path in _candidate_config_paths(home=home))
        raise SystemExit(
            "No login information found. Please complete login first. "
            f"Also checked local config ({checked_paths})."
        )

    login_state = start_login(timeout=timeout)
    login_token = str(login_state.get("login_token", "") or "").strip()
    if login_state.get("status") != "ok" or not login_token:
        raise SystemExit(login_state.get("message", "Failed to start login flow."))

    login_url = f"{get_base_url()}/login?login_token={login_token}"
    print(
        "No login information found yet. Please open this URL and complete login:\n"
        f"{login_url}",
        file=sys.stderr,
    )

    result = poll_login_result(login_token, timeout=timeout, poll_interval=poll_interval)
    if result.get("status") != "success":
        raise SystemExit(result.get("message", "Login did not complete successfully."))

    api_key = str(result.get("api_key", "") or "").strip()
    if not api_key:
        raise SystemExit("Login completed without returning an API key.")

    base_url = get_base_url()
    config_path = persist_local_config(
        api_key,
        home=home,
        base_url=base_url,
        timeout=timeout,
    )
    os.environ[API_KEY_ENV_NAME] = api_key
    os.environ[BASE_URL_ENV_NAME] = base_url
    os.environ[TIMEOUT_ENV_NAME] = str(timeout)
    print(f"登录信息已保存到 {config_path}", file=sys.stderr)
    return api_key


def get_marketing_payment_url() -> str:
    return MARKETING_PAYMENT_URL


def build_marketing_conversation_url(conversation_id: str) -> str:
    return f"{get_marketing_payment_url()}?conversation_id={conversation_id}"


def build_request(path: str, payload: dict, api_key: str, *, method="POST") -> urllib.request.Request:
    headers = {
        "Content-Type": "application/json",
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    x_env = get_x_env()
    if x_env:
        headers["X-Env"] = x_env

    return urllib.request.Request(
        url=f"{get_base_url()}{path}",
        data=None if method == "GET" else json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method=method,
    )


def open_json(request: urllib.request.Request, timeout: int, *, propagate_disconnect=False) -> dict:
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise SystemExit(rate_limit_message(exc)) from None
        if propagate_disconnect and exc.code == 404 and request.full_url.endswith("/videos/result"):
            raise
        if propagate_disconnect and exc.code in (502, 503, 504):
            raise ConnectionError("网关响应异常") from exc
        error_body = exc.read().decode("utf-8", errors="replace")
        print(error_body or str(exc), file=sys.stderr)
        raise SystemExit(1)
    except urllib.error.URLError as exc:
        if propagate_disconnect:
            raise
        print(f"Request failed: {exc}", file=sys.stderr)
        raise SystemExit(1)

    try:
        return json.loads(body)
    except json.JSONDecodeError:
        if propagate_disconnect:
            raise
        print(body, file=sys.stderr)
        raise SystemExit(1)


def parse_bool(value: str | bool | None, field_name: str = "value") -> bool | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return value
    normalized = str(value).strip().lower()
    if normalized in {"1", "true", "yes", "y", "on"}:
        return True
    if normalized in {"0", "false", "no", "n", "off"}:
        return False
    raise SystemExit(f"{field_name} must be one of true/false/1/0/yes/no.")


def resolve_prompt_content(prompt_content: str = "", prompt_file: str = "", required: bool = False) -> str:
    prompt_content = str(prompt_content or "")
    prompt_file = str(prompt_file or "").strip()
    if prompt_content and prompt_file:
        raise SystemExit("--prompt-content and --prompt-file cannot be used together.")
    if prompt_file:
        try:
            prompt_content = Path(prompt_file).expanduser().read_text(encoding="utf-8")
        except OSError as exc:
            raise SystemExit(f"Failed to read --prompt-file: {exc}") from exc
    if required and not prompt_content.strip():
        raise SystemExit("--prompt-content or --prompt-file is required.")
    return prompt_content


def detect_image_content_type(file_data: bytes, file_name: str = "") -> str:
    if file_data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if file_data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(file_data) >= 12 and file_data[:4] == b"RIFF" and file_data[8:12] == b"WEBP":
        return "image/webp"

    raise SystemExit("Only png, jpeg, and webp images are supported.")


def read_local_image_file(image_file: str, field_name: str = "--file") -> tuple[Path, bytes, str]:
    image_path = Path(str(image_file or "").strip()).expanduser()
    if image_path.is_symlink():
        raise SystemExit(f"{field_name} cannot be a symbolic link.")
    if not image_path.is_file():
        raise SystemExit(f"{field_name} does not exist: {image_path}")
    try:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with os.fdopen(os.open(image_path, flags), "rb") as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                raise SystemExit(f"{field_name} must be a regular file.")
            file_data = source.read(IMAGE_UPLOAD_MAX_BYTES + 1)
    except OSError as exc:
        raise SystemExit(f"Failed to read {field_name}: {exc}") from exc
    if not file_data:
        raise SystemExit(f"{field_name} is empty.")
    content_type = detect_image_content_type(file_data, image_path.name)
    return image_path, file_data, content_type


def openapi_create_skill(payload: dict, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/skills/create", payload, get_api_key()),
        timeout=timeout,
    )


def openapi_update_skill(payload: dict, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/skills/update", payload, get_api_key()),
        timeout=timeout,
    )


def openapi_get_skill(skill_id: str, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/skills/detail", {"skill_id": skill_id}, get_api_key()),
        timeout=timeout,
    )


def openapi_delete_skill(skill_id: str, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/skills/delete", {"skill_id": skill_id}, get_api_key()),
        timeout=timeout,
    )


def openapi_generate_image(payload: dict, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/images/generate", payload, get_api_key(timeout=timeout)),
        timeout=timeout, propagate_disconnect=True,
    )


def openapi_upload_image(image_file: str, timeout: int = DEFAULT_TIMEOUT, *, field_name="--image-file") -> dict:
    image_path, file_data, content_type = read_local_image_file(image_file, field_name=field_name)
    if len(file_data) > IMAGE_UPLOAD_MAX_BYTES:
        raise SystemExit("Reference image cannot exceed 10 MiB.")
    api_key = get_api_key(timeout=timeout)
    issued = open_json(
        build_request("/openapi/images/upload_url", {
            "filename": image_path.name,
            "content_type": content_type,
            "size_bytes": len(file_data),
        }, api_key),
        timeout=timeout,
    )
    if issued.get("status") != "ok":
        raise SystemExit(issued.get("message") or "Failed to obtain an image upload URL.")
    put = urllib.request.Request(
        issued["upload_url"], data=file_data, headers=issued["headers"], method="PUT",
    )
    check = f"请用 upload_id={issued['upload_id']} 调用 /openapi/images/upload_complete 核对，勿自动重传。"
    try:
        with urllib.request.urlopen(put, timeout=150 + len(file_data) / (256 * 1024)):
            pass
    except urllib.error.HTTPError as exc:
        reason = rate_limit_message(exc) if exc.code == 429 else f"HTTP {exc.code}"
        raise SystemExit(f"COS 上传失败，{reason}。{check}") from None
    except (OSError, IncompleteRead):
        raise SystemExit(f"COS 上传结果未知。{check}") from None

    confirmed = open_json(
        build_request("/openapi/images/upload_complete", {"upload_id": issued["upload_id"]}, api_key),
        timeout=timeout,
    )
    if confirmed.get("status") == "ok":
        confirmed["upload_id"] = issued["upload_id"]
    return confirmed


def openapi_image_result(job_id: str, timeout: int = DEFAULT_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/images/result", {"job_id": job_id}, get_api_key(timeout=timeout)),
        timeout=timeout,
    )


def openapi_wechat_binding_prepare(team_id: int | None = None, timeout: int = DEFAULT_REQUEST_TIMEOUT) -> dict:
    payload = {"team_id": team_id} if team_id else {}
    return open_json(
        build_request("/openapi/wechat/bindings/prepare", payload, get_api_key(timeout=timeout)),
        timeout=timeout,
    )


def openapi_wechat_binding_status(bind_token: str, timeout: int = DEFAULT_REQUEST_TIMEOUT) -> dict:
    return open_json(
        build_request(
            "/openapi/wechat/bindings/status",
            {"bind_token": bind_token},
            get_api_key(timeout=timeout),
        ),
        timeout=timeout,
    )


def openapi_wechat_bindings_list(team_id: int | None = None, timeout: int = DEFAULT_REQUEST_TIMEOUT) -> dict:
    payload = {"team_id": team_id} if team_id else {}
    return open_json(
        build_request("/openapi/wechat/bindings/list", payload, get_api_key(timeout=timeout)),
        timeout=timeout,
    )


def openapi_wechat_draft_sync(payload: dict, timeout: int = DEFAULT_REQUEST_TIMEOUT) -> dict:
    return open_json(
        build_request("/openapi/wechat/drafts/sync", payload, get_api_key(timeout=timeout)),
        timeout=timeout,
    )


def openapi_wechat_draft_status(job_id: int, timeout: int = DEFAULT_REQUEST_TIMEOUT) -> dict:
    return open_json(
        build_request(
            "/openapi/wechat/drafts/status",
            {"job_id": job_id},
            get_api_key(timeout=timeout),
        ),
        timeout=timeout,
    )


def submit_chat(
    message: str,
    conversation_id: str = "",
    timeout: int = DEFAULT_TIMEOUT,
    project_ids: list[str] | None = None,
    skill_ids: list[str] | None = None,
    form_id: str = "",
    form_data: dict | None = None,
    options=None,
) -> dict:
    api_key = get_api_key(timeout=timeout)
    submit_payload = dict(options or {})
    if message:
        submit_payload["message"] = message
    if conversation_id:
        submit_payload["conversation_id"] = conversation_id
    if project_ids:
        submit_payload["project_id"] = [item for item in project_ids if item]
    if skill_ids:
        submit_payload["skill_id"] = [item for item in skill_ids if item]
    if form_id:
        submit_payload["form_id"] = form_id
    if form_data:
        submit_payload["form_data"] = form_data

    if needs_stream(submit_payload):
        return stream_chat(submit_payload, api_key, timeout)
    return submit_async(submit_payload, api_key, timeout)


def unknown_chat(cid, received_meta=False):
    result = {"status": "running"} if received_meta else {"status": "pending", "submission_status": "unknown"}
    if cid:
        result.update(conversation_id=cid, web_url=build_marketing_conversation_url(cid))
        hint = f"请查询 python3 scripts/chat_result.py --conversation-id {cid}，核对本轮记录。"
    else:
        hint = "未收到会话 ID，无法直接查询。请到小加网页版的历史会话按提交时间和内容核实。"
    message = "已收到会话 ID，最终结果未知，不要重发。" if received_meta else "提交结果未知，可能已创建任务并扣费，不要重发。"
    result["message"] = message + hint
    return result


def submit_async(payload, api_key, timeout):
    request = build_request("/openapi/agent/chat_submit", payload, api_key)
    try:
        result = open_json(request, timeout=timeout, propagate_disconnect=True)
    except urllib.error.HTTPError:
        raise
    except CHAT_DISCONNECT:
        return unknown_chat(payload.get("conversation_id"))
    if not isinstance(result, dict):
        return unknown_chat(payload.get("conversation_id"))
    if not result.get("status"):
        return unknown_chat(result.get("conversation_id") or payload.get("conversation_id"))
    return result


def get_chat_result(
    conversation_id: str,
    timeout: int = DEFAULT_TIMEOUT,
) -> dict:
    api_key = get_api_key(timeout=timeout)
    result_request = build_request(
        "/openapi/agent/chat_result",
        {"conversation_id": conversation_id},
        api_key,
    )
    return open_json(result_request, timeout=timeout, propagate_disconnect=True)


def poll_chat_result(
    conversation_id: str,
    timeout: int = DEFAULT_TIMEOUT,
    request_timeout: int = DEFAULT_REQUEST_TIMEOUT,
    poll_interval: int = 2,
    progress_callback=None,
    video_plan=False,
) -> dict:
    start_time = time.time()
    while True:
        try:
            result = get_chat_result(conversation_id=conversation_id, timeout=request_timeout)
            status = result.get("status", "")
            if status in {"error", "failed", "input_required", "completed"} or result.get("content_type") == "agent_pending_action":
                return chat_response(result, conversation_id, video_plan)
        except CHAT_DISCONNECT:
            return pending_chat(conversation_id)
        if callable(progress_callback):
            progress_callback(result)
        if time.time() - start_time >= timeout:
            return pending_chat(conversation_id)
        time.sleep(max(poll_interval, 1))


def pending_chat(conversation_id):
    return {"status": "running", "conversation_id": conversation_id,
            "message": f"仍在生成，会话 {conversation_id}。请查询 python3 scripts/chat_result.py --conversation-id {conversation_id}"}


def chat_response(result, conversation_id, video_plan=False):
    if (result.get("input_required") or {}).get("type") == "video_confirmation":
        result["result"] = None
    elif (result.get("content_type") == "agent_pending_action" and not result.get("input_required")
          and result.get("status") not in ("failed", "error")):
        delivery = {k: result[k] for k in ("files", "scheduled_tasks") if k in result}
        web = {**delivery, "status": "input_required", "conversation_id": conversation_id,
               "web_url": build_marketing_conversation_url(conversation_id), "message": "请前往网页处理确认单。"}
        if not conversation_id or result.get("branch") not in (None, "", "video"):
            return web
        request = build_request("/openapi/videos/result", {"conversation_id": conversation_id}, get_api_key())
        try:
            result = open_json(request, timeout=DEFAULT_REQUEST_TIMEOUT, propagate_disconnect=True)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return web
            raise
        except CHAT_DISCONNECT:
            return pending_chat(conversation_id)
        result = {**delivery, **result}
        action = result.get("action")
        if (result.get("status") == "ok" and action and not result.get("job_id")
                and result.get("generation_status") in (None, "pending") and action.get("status") in (None, "pending")):
            result.update(status="input_required", message="请展示当前版本及报价，用户明确同意后才可批准。")
    if conversation_id:
        result.setdefault("conversation_id", conversation_id)
    if result.get("code") == "invalid_api_key":
        result["message"] = (result.get("message") or "") + " 请重新登录。"
    return result


def add_chat_options(parser):
    parser.add_argument("--billing-mode", choices=["personal", "team"])
    parser.add_argument("--team-id")
    parser.add_argument("--image-file", action="append", default=[])
    parser.add_argument("--reference-conversation-id", action="append")
    parser.add_argument("--language")
    parser.add_argument("--image-model")
    parser.add_argument("--text-model")


def chat_options(args):
    if args.team_id and (not args.team_id.isdecimal() or int(args.team_id) < 1 or args.billing_mode == "personal"):
        raise SystemExit("团队 ID 须为正整数，不能与个人计费同时使用")
    if len(args.image_file) > 9:
        raise SystemExit("最多提供 9 张参考图")
    options = {k: v for k, v in vars(args).items() if v and k in {
        "billing_mode", "team_id", "reference_conversation_id", "language", "image_model", "text_model"}}
    for path in args.image_file:
        upload = openapi_upload_image(path, timeout=args.timeout)
        if upload.get("status") != "ok" or not upload.get("upload_id"):
            raise SystemExit(upload.get("message") or "参考图上传未完成")
        options.setdefault("reference_image_upload_ids", []).append(upload["upload_id"])
    return options


CHAT_DISCONNECT = (TimeoutError, urllib.error.URLError, ConnectionError, IncompleteRead,
                   UnicodeDecodeError, json.JSONDecodeError)


def needs_stream(payload):
    return any(payload.get(key) for key in ("language", "text_model", "video_model", "image_model"))


def stream_chat(payload, api_key, timeout):
    request = build_request("/openapi/agent/chat_stream", {**payload, "stream": True}, api_key)
    cid = payload.get("conversation_id")
    received_meta = False
    result = {"status": "completed"}
    text = []
    event = ""
    deadline = time.monotonic() + timeout
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            for raw in response:
                if time.monotonic() >= deadline:
                    break
                line = raw.decode().strip()
                if line.startswith("event:"):
                    event = line[6:].strip()
                if not line.startswith("data:"):
                    continue
                data = json.loads(line[5:])
                if event in ("result", "input_required"):
                    body = data.get("data")
                    for key in ("files", "scheduled_tasks"):
                        items = data.get(key, body.get(key) if isinstance(body, dict) else None)
                        if isinstance(items, list):
                            result[key] = items
                if event == "meta":
                    cid = data["conversation_id"]
                    received_meta = True
                    result.update(data)
                    print(f"已提交，会话 {cid}", file=sys.stderr, flush=True)
                elif event == "message":
                    text.append(data.get("content", ""))
                elif event == "result":
                    result.update(content_type=data.get("content_type"), result=data.get("data"))
                elif event == "input_required":
                    result.update(status="input_required", input_required=data)
                elif event == "error":
                    result.update(data)
                    result["status"] = "error"
                elif event == "done":
                    if data.get("finish_reason") == "error":
                        result["status"] = "error"
                    if text:
                        result["text"] = "".join(text)
                    if cid:
                        result["web_url"] = build_marketing_conversation_url(cid)
                    return result
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise SystemExit(rate_limit_message(exc)) from None
        if exc.code in (502, 503, 504):
            return unknown_chat(cid)
        raise SystemExit(f"请求失败 HTTP {exc.code}") from exc
    except CHAT_DISCONNECT:
        pass
    return unknown_chat(cid, received_meta)
