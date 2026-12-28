#!/usr/bin/env python3
"""按会话导出 PPTX，多份演示文稿时指定任务。"""
import argparse
import json

from _openapi_common import build_request, get_api_key, get_default_timeout, open_json


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--conversation-id", required=True)
    parser.add_argument("--job-id")
    parser.add_argument("--timeout", type=int, default=get_default_timeout())
    args = parser.parse_args()
    if not args.conversation_id.strip():
        parser.error("需要有效会话 ID")
    payload = {"conversation_id": args.conversation_id.strip()}
    if args.job_id is not None:
        if not args.job_id.strip():
            parser.error("任务 ID 不能为空")
        payload["job_id"] = args.job_id.strip()
    request = build_request("/openapi/ppt/export", payload, get_api_key(timeout=args.timeout))
    result = open_json(request, timeout=args.timeout)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result.get("status") == "ok" and result.get("pptx_url") else 1


if __name__ == "__main__":
    raise SystemExit(main())
