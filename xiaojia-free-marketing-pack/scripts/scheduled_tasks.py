#!/usr/bin/env python3
"""查看和管理本人定时任务。删除不可恢复，必须获得用户明确确认。"""
import argparse
import json

from _openapi_common import build_request, get_api_key, get_default_timeout, open_json


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["list", "detail", "pause", "resume", "delete"])
    parser.add_argument("task_id", nargs="?")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--offset", type=int)
    parser.add_argument("--confirm", action="store_true", help="用户明确确认删除指定任务")
    parser.add_argument("--timeout", type=int, default=get_default_timeout())
    args = parser.parse_args()
    if args.operation == "list":
        if args.task_id or args.limit is not None and not 1 <= args.limit <= 100:
            parser.error("列表不接受任务 ID，每页 1 至 100 条")
        if args.offset is not None and not 0 <= args.offset < 2**31:
            parser.error("offset 超出范围")
        payload = {k: v for k, v in vars(args).items() if k in {"limit", "offset"} and v is not None}
    else:
        task_id = (args.task_id or "").strip()
        if not 1 <= len(task_id) <= 64 or args.limit is not None or args.offset is not None:
            parser.error("请仅提供有效任务 ID")
        if args.operation == "delete" and not args.confirm:
            parser.error("删除不可恢复，须用户明确确认后传 --confirm")
        payload = {"task_id": task_id}
    path = "/openapi/scheduled_tasks/" + args.operation
    result = open_json(build_request(path, payload, get_api_key(timeout=args.timeout)), timeout=args.timeout)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result.get("status") == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
