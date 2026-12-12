"""截图识别：一张截图（可能切成多段）→ 消息列表。"""

import asyncio
import json
import logging

from . import cache
from .config import SERVER_DIR, settings
from .llm import call_json
from .prompts import load_prompt
from .schemas import RecognizedMessage
from .request_model import get_client_model_config

log = logging.getLogger("recognize")

FIXTURE = SERVER_DIR / "fixtures" / "messages.json"


async def recognize(segments: list[str]) -> list[RecognizedMessage]:
    if settings.mock:
        await asyncio.sleep(settings.mock_delay)
        data = json.loads(FIXTURE.read_text(encoding="utf-8"))
        return [RecognizedMessage(speaker=m["speaker"], text=m["text"]) for m in data]

    prompt = load_prompt(settings.recognize_prompt)
    request_config = get_client_model_config()
    model = request_config.vision_model if request_config else settings.vision_model
    key = cache.make_key("recognize", model, prompt, segments)
    use_cache = settings.cache_enabled and request_config is None
    raw = cache.get(key) if use_cache else None
    if raw is None:
        intro = (
            f"以下是同一张聊天截图从上到下切成的 {len(segments)} 段，请按顺序识别。"
            if len(segments) > 1
            else "以下是一张聊天截图，请识别。"
        )
        content = [{"type": "text", "text": intro}] + [
            {"type": "image_url", "image_url": {"url": seg}} for seg in segments
        ]
        raw = await call_json(
            label="recognize",
            model=model,
            messages=[{"role": "system", "content": prompt}, {"role": "user", "content": content}],
            budget=settings.recognize_timeout,
            max_tokens=settings.recognize_max_tokens,
            check=lambda d: isinstance(d.get("messages"), list),
        )
        if use_cache:
            cache.put(key, raw)
    else:
        log.info("recognize cache hit")

    return clean_messages(raw["messages"])


def clean_messages(items: list) -> list[RecognizedMessage]:
    result: list[RecognizedMessage] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "").strip()
        speaker = str(item.get("speaker") or "").strip() or "未知"
        if not text:
            continue
        # 分段接缝处模型偶尔会重复输出同一条
        if result and result[-1].speaker == speaker and result[-1].text == text:
            continue
        result.append(RecognizedMessage(speaker=speaker, text=text))
    return result
