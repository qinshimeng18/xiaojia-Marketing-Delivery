#!/usr/bin/env python3
"""视频方案/批准/拒绝/结果；生成仍由既有小加 Agent 执行。"""
import argparse
import json
import sys
from http.client import IncompleteRead
from urllib.error import HTTPError, URLError

from _openapi_common import build_marketing_conversation_url, build_request, get_api_key, get_default_timeout, open_json, add_chat_options, chat_options, poll_chat_result, chat_response, needs_stream, stream_chat, submit_async


def main():
    parser = argparse.ArgumentParser(description="小加视频生成：先方案，明确确认后付费生成")
    parser.add_argument("operation", choices=["plan", "result", "approve", "reject"])
    parser.add_argument("--engine", choices=["auto", "code", "model"], help="仅 plan，默认 auto")
    parser.add_argument("--video-model", help="仅 plan，使用 /openapi/models 中的视频模型 ID")
    parser.add_argument("--message", default="")
    add_chat_options(parser)
    parser.add_argument("--conversation-id", default="")
    parser.add_argument("--action-id", default="")
    parser.add_argument("--revision", type=int)
    parser.add_argument("--confirm", action="store_true")
    parser.add_argument("--price-token", default="")
    parser.add_argument("--timeout", type=int, default=get_default_timeout())
    args = parser.parse_args()
    if args.engine and args.operation != "plan":
        parser.error("--engine 只用于 plan")
    if args.video_model and args.operation != "plan":
        parser.error("--video-model 只用于 plan")
    if args.operation != "plan" and any((args.image_file, args.language, args.text_model, args.image_model,
                                         args.billing_mode, args.team_id, args.reference_conversation_id)):
        parser.error("参考图、语言、模型、计费和历史引用参数仅用于 plan")
    if args.operation == "plan":
        if not args.message.strip():
            parser.error("plan 需要 --message")
        args.video_model = (args.video_model or "").strip()
        engine = args.engine or ("model" if args.video_model else "auto")
        if engine != "model" and args.video_model:
            parser.error("指定 --video-model 时仅支持 model 引擎")
        prefix = "用代码制作：" if engine == "code" else ""
        detail = "分镜" if engine == "model" else "制作要求"
        payload = {
            "message": f"{prefix}请生成视频方案，展示{detail}和预计积分，等待确认后再生成视频。需求：{args.message}",
            "video_plan": True,
        }
        if engine != "model":
            payload["allow_code_video"] = True
        if args.video_model:
            payload["video_model"] = args.video_model
        if args.conversation_id:
            payload["conversation_id"] = args.conversation_id
        payload.update(chat_options(args))
        key = get_api_key(timeout=args.timeout)
        if needs_stream(payload):
            result = stream_chat(payload, key, args.timeout)
        else:
            result = submit_async(payload, key, args.timeout)
        cid = result.get("conversation_id") or args.conversation_id
        if (not needs_stream(payload) and cid and result.get("submission_status") != "unknown"
                and result.get("status") in {"accepted", "running", "pending"}):
            print(f"已提交，会话 {cid}", file=sys.stderr, flush=True)
            scope = {k: result[k] for k in ("billing_mode", "team_id") if k in result}
            result = poll_chat_result(cid, timeout=args.timeout, video_plan=True)
            result.update(scope)
        else:
            result = chat_response(result, cid, video_plan=True)
        card = result.get("input_required") or result.get("action")
        if card and result.get("status") == "input_required" and args.video_model not in ("", "auto"):
            actual = ((card.get("action") or card).get("params") or {}).get("model")
            if actual != args.video_model:
                result.update(model_mismatch=True, message=(
                    f"指定模型为 {args.video_model}，确认卡模型为 {actual or '未提供'}，"
                    "无法核对一致，不得批准。请核对模型目录与方案。"))
    else:
        if not args.conversation_id:
            parser.error("需要 --conversation-id")
        payload = {"conversation_id": args.conversation_id}
        path = "/openapi/videos/result"
        if args.operation == "result" and args.action_id:
            payload["action_id"] = args.action_id
        if args.operation in {"approve", "reject"}:
            if not args.action_id:
                parser.error("需要 --action-id")
            action = {"op": f"{args.operation}_pending_action", "action_id": args.action_id}
            if args.operation == "approve":
                if not args.confirm or args.revision is None or args.revision < 1:
                    parser.error("付费生成需用户明确确认，提供 --revision N --confirm")
                action["revision"] = args.revision
                if args.price_token:
                    action["price_confirmation_token"] = args.price_token
            payload["pending_action"] = action
            payload["stream"] = False
            path = "/openapi/agent/chat_stream"
        request = build_request(path, payload, get_api_key(timeout=args.timeout))
        try:
            result = open_json(request, timeout=args.timeout, propagate_disconnect=args.operation == "approve")
            if args.operation == "approve" and (not isinstance(result, dict) or not result.get("status")):
                raise ConnectionError("批准响应缺少状态")
        except HTTPError:
            raise
        except (TimeoutError, URLError, ConnectionError, IncompleteRead, UnicodeDecodeError, json.JSONDecodeError):
            if args.operation != "approve":
                raise
            result = {
                "status": "pending", "submission_status": "unknown",
                "conversation_id": args.conversation_id, "action_id": args.action_id,
                "message": "批准响应超时或连接中断，请查询视频结果，不要重复批准。",
            }
    conversation = result.get("conversation_id") or args.conversation_id
    if conversation and not result.get("web_url"):
        result["web_url"] = build_marketing_conversation_url(conversation)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if result.get("status") in {"running", "pending", "accepted", "timeout"} and args.operation == "plan":
        return 2
    if result.get("generation_status") == "failed":
        return 1
    if result.get("generation_status") in {"queued", "running", "executing"} or result.get("status") == "pending":
        return 2
    return 1 if result.get("status") in {"error", "failed"} else 0


if __name__ == "__main__":
    raise SystemExit(main())
