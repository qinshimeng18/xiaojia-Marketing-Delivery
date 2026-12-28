#!/usr/bin/env python3
"""分步登录，不向宿主返回 API Key。"""
import argparse
import json
import sys
from urllib.parse import urlencode

from _openapi_common import (_candidate_config_paths, get_api_key, get_base_url, get_login_result,
                     persist_local_config, start_login, write_private_json)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["check", "start", "status"])
    if any(arg.split("=")[0] == "--login-token" for arg in sys.argv[1:]):
        parser.error("1.2.0 已改为本机保存授权状态。请重新运行 login.py start，授权后运行 login.py status。")
    op = parser.parse_args().operation
    path = _candidate_config_paths()[0].with_suffix(".pending.json")
    if op == "check":
        try:
            get_api_key(auto_login=False)
        except SystemExit:
            print('{"status":"login_required"}')
            return 1
        print('{"status":"configured"}')
        return 0
    base = get_base_url()
    if op == "start":
        token = start_login(timeout=20).get("login_token")
        if not token:
            raise SystemExit("无法获取登录链接")
        write_private_json(path, {"token": token, "base": base})
        print(json.dumps({"login_url": base + "/login?" + urlencode({"login_token": token})}))
        return 0
    if not path.is_file():
        raise SystemExit("请先运行 login.py start")
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(state, dict) or not state.get("base") or not state.get("token"):
            raise ValueError
    except ValueError:
        path.unlink(missing_ok=True)
        raise SystemExit("登录状态损坏，请重新登录") from None
    if state["base"] != base:
        raise SystemExit("服务地址变化，请重新登录")
    result = get_login_result(state["token"], timeout=20)
    status = result.get("status")
    if status == "success" and result.get("api_key"):
        persist_local_config(result["api_key"], base_url=base)
        path.unlink()
        print('{"status":"success"}')
        return 0
    if status in {"pending", "waiting"}:
        print('{"status":"pending"}')
        return 2
    path.unlink(missing_ok=True)
    raise SystemExit("登录失败或已过期，请重新登录")


if __name__ == "__main__":
    raise SystemExit(main())
