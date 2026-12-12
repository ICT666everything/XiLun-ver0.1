"""唯一调用模型的地方：超时、错误映射、JSON 解析与重试、用量日志。

日志只记录耗时、token 用量和错误类型，不记录聊天内容。
"""

import asyncio
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Callable

import json_repair
from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI

from .config import settings
from .errors import AppError
from .request_model import get_client_model_config

log = logging.getLogger("llm")

_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        # 重试由 call_json 自己控制，避免 SDK 重试把总耗时拖过超时上限
        _client = AsyncOpenAI(base_url=settings.llm_base_url, api_key=settings.llm_api_key, max_retries=0)
    return _client


@dataclass
class ChatResult:
    text: str
    finish_reason: str | None
    prompt_tokens: int
    completion_tokens: int


async def chat(model: str, messages: list[dict], *, timeout: float, max_tokens: int) -> ChatResult:
    kwargs: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": settings.temperature,
        "max_tokens": max_tokens,
        "timeout": timeout,
    }
    if settings.json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    request_config = get_client_model_config()
    if settings.require_client_credentials and not settings.mock and request_config is None:
        raise AppError("MODEL_CONFIG_REQUIRED")
    if request_config is not None:
        # Request-scoped client: user keys are not retained in a process-wide client cache.
        client = AsyncOpenAI(base_url=settings.llm_base_url, api_key=request_config.api_key, max_retries=0)
    else:
        client = get_client()
    try:
        resp = await asyncio.wait_for(client.chat.completions.create(**kwargs), timeout=timeout)
    except (asyncio.TimeoutError, APITimeoutError):
        raise AppError("MODEL_TIMEOUT") from None
    except APIStatusError as e:
        log.warning("upstream HTTP %s", e.status_code)
        if e.status_code == 429:
            raise AppError("UPSTREAM_ERROR", "模型平台繁忙或已限流，请稍后再试") from None
        if e.status_code in (401, 402, 403):
            raise AppError("UPSTREAM_ERROR", "模型平台拒绝了请求（密钥或余额问题），请联系开发者") from None
        raise AppError("UPSTREAM_ERROR") from None
    except APIConnectionError as e:
        log.warning("upstream connection error: %s", e)
        raise AppError("UPSTREAM_ERROR", "无法连接模型平台，请稍后再试") from None
    finally:
        if request_config is not None:
            await client.close()

    choice = resp.choices[0] if resp.choices else None
    usage = resp.usage
    return ChatResult(
        text=(choice.message.content or "") if choice else "",
        finish_reason=choice.finish_reason if choice else None,
        prompt_tokens=usage.prompt_tokens if usage else 0,
        completion_tokens=usage.completion_tokens if usage else 0,
    )


_THINK = re.compile(r"<think>.*?</think>", re.S)
_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.S)


def parse_json(text: str) -> dict | None:
    """从模型输出中取出 JSON 对象。容忍代码块标记、思考过程和少量格式错误。"""
    if not text:
        return None
    text = _THINK.sub("", text).strip()
    fence = _FENCE.search(text)
    if fence:
        text = fence.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    body = text[start : end + 1]
    try:
        data = json.loads(body)
    except json.JSONDecodeError:
        try:
            data = json_repair.loads(body)
        except Exception:
            return None
    return data if isinstance(data, dict) else None


async def call_json(
    *,
    label: str,
    model: str,
    messages: list[dict],
    budget: float,
    max_tokens: int,
    check: Callable[[dict], bool],
) -> dict:
    """调用模型并返回解析好的 JSON。解析失败重试一次；总耗时不超过 budget 秒。"""
    deadline = time.monotonic() + budget
    for attempt in (1, 2):
        remaining = deadline - time.monotonic()
        if remaining < 3:
            raise AppError("MODEL_TIMEOUT")

        started = time.monotonic()
        result = await chat(model, messages, timeout=remaining, max_tokens=max_tokens)
        log.info(
            "%s attempt=%d model=%s %.1fs tokens=%d+%d finish=%s",
            label, attempt, model, time.monotonic() - started,
            result.prompt_tokens, result.completion_tokens, result.finish_reason,
        )

        if result.finish_reason == "length":
            # 同样的输入重试也会被截断，直接报错
            raise AppError("MODEL_BAD_OUTPUT", "内容过长，模型输出被截断，请减少消息数量后重试")

        data = parse_json(result.text)
        if data is not None and check(data):
            return data
        log.warning("%s attempt=%d: output not parseable", label, attempt)

    raise AppError("MODEL_BAD_OUTPUT")
