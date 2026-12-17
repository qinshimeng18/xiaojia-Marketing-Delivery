#!/usr/bin/env python3
import argparse
import json

from _openapi_common import (
    DEFAULT_REQUEST_TIMEOUT,
    build_login_url,
    find_api_key,
    get_login_result,
    persist_local_config,
    start_login,
)


def main() -> int:
    parser = argparse.ArgumentParser(description="检查或完成小加同学账号登录。")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check", help="检查本地是否已有登录凭据。")
    commands.add_parser("start", help="获取登录链接。")
    status = commands.add_parser("status", help="查询授权状态，授权成功后保存凭据。")
    status.add_argument("--login-token", required=True)
    args = parser.parse_args()

    if args.command == "check":
        output = {"status": "ready" if find_api_key() else "login_required"}
    elif args.command == "start":
        result = start_login(timeout=DEFAULT_REQUEST_TIMEOUT)
        token = result.get("login_token")
        if result.get("status") != "ok" or not token:
            raise SystemExit("暂时无法获取小加登录链接，请重试。")
        output = {
            "status": "pending",
            "login_url": build_login_url(token),
            "login_token": token,
            "expires_in": result.get("expires_in"),
        }
    else:
        result = get_login_result(args.login_token, timeout=DEFAULT_REQUEST_TIMEOUT)
        state = result.get("status")
        if state == "success" and result.get("api_key"):
            persist_local_config(result["api_key"])
            output = {"status": "ready"}
        elif state == "pending":
            output = {"status": "pending"}
        else:
            output = {"status": "failed", "message": "登录链接可能已失效，请重新发起登录。"}

    print(json.dumps(output, ensure_ascii=False))
    return 1 if output["status"] == "failed" else 0


if __name__ == "__main__":
    raise SystemExit(main())
