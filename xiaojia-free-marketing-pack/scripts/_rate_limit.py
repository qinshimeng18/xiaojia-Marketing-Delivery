"""Parse Retry-After without issuing a second request."""
from email.utils import parsedate_to_datetime
from math import ceil
import time


def rate_limit_message(error):
    value = (error.headers or {}).get("Retry-After", "").strip()
    try:
        seconds = int(value) if value.isdecimal() else ceil(parsedate_to_datetime(value).timestamp() - time.time())
        wait = f"请至少等待 {max(0, seconds)} 秒"
    except (ValueError, TypeError, OverflowError, OSError):
        wait = "请稍后再试"
    return f"HTTP 429 请求过于频繁，{wait}，不要自动重试。"
