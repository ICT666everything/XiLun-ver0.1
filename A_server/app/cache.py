"""结果缓存：同样的输入 + 同样的模型 + 同样的提示词，直接返回上次的模型输出。

调试时省钱，现场演示时结果和彩排一致。缓存的是模型原始输出（解析后的 JSON），
校验逻辑每次都重新跑，所以改了 validate.py 不需要清缓存；改了提示词会自动失效。
注意：缓存文件包含用户的聊天内容，只存在服务器本地，不要提交到仓库。
"""

import hashlib
import json
import logging
import os
from typing import Any

from .config import settings

log = logging.getLogger("cache")


def make_key(*parts: Any) -> str:
    blob = json.dumps(parts, ensure_ascii=False, sort_keys=True, default=str)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def get(key: str) -> dict | None:
    if not settings.cache_enabled:
        return None
    path = settings.cache_dir / f"{key}.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, json.JSONDecodeError) as e:
        log.warning("cache read failed: %s", e)
        return None


def put(key: str, value: dict) -> None:
    if not settings.cache_enabled:
        return
    try:
        settings.cache_dir.mkdir(parents=True, exist_ok=True)
        path = settings.cache_dir / f"{key}.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, path)
    except OSError as e:
        log.warning("cache write failed: %s", e)
