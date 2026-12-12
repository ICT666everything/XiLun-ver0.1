"""论证分析：消息列表 → Analysis。"""

import asyncio
import json
import logging

from . import cache
from .config import SERVER_DIR, settings
from .llm import call_json
from .prompts import load_prompt
from .schemas import Analysis, Message
from .validate import build_analysis
from .request_model import get_client_model_config

log = logging.getLogger("analyze")

FIXTURE = SERVER_DIR / "fixtures" / "analysis.json"


def format_messages(messages: list[Message]) -> str:
    lines = [f"以下是讨论记录，共 {len(messages)} 条："]
    for m in messages:
        text = " ".join(m.text.split())  # 消息内换行压成空格，保证一条一行
        lines.append(f"[{m.id}] {m.speaker}：{text}")
    return "\n".join(lines)


async def analyze(messages: list[Message]) -> Analysis:
    if settings.mock:
        await asyncio.sleep(settings.mock_delay * 2)
        return Analysis.model_validate(json.loads(FIXTURE.read_text(encoding="utf-8")))

    prompt = load_prompt(settings.analyze_prompt)
    user_text = format_messages(messages)
    request_config = get_client_model_config()
    model = request_config.text_model if request_config else settings.text_model
    key = cache.make_key("analyze", model, prompt, user_text)
    use_cache = settings.cache_enabled and request_config is None
    raw = cache.get(key) if use_cache else None
    if raw is None:
        raw = await call_json(
            label="analyze",
            model=model,
            messages=[{"role": "system", "content": prompt}, {"role": "user", "content": user_text}],
            budget=settings.analyze_timeout,
            max_tokens=settings.analyze_max_tokens,
            check=lambda d: isinstance(d.get("units"), list),
        )
        if use_cache:
            cache.put(key, raw)
    else:
        log.info("analyze cache hit")

    analysis, dropped = build_analysis(raw, messages)
    log.info(
        "analyze result: topics=%d units=%d relations=%d dropped=%s",
        len(analysis.topics), len(analysis.units), len(analysis.relations), dropped or "{}",
    )
    return analysis
