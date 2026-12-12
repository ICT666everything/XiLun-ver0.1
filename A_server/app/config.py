"""运行配置。全部从环境变量读取，本地开发时写在 server/.env 里（不进仓库）。"""

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

SERVER_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SERVER_DIR / ".env")


def _str(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def _bool(name: str, default: bool) -> bool:
    value = _str(name)
    if not value:
        return default
    return value.lower() in ("1", "true", "yes", "on")


def _int(name: str, default: int) -> int:
    value = _str(name)
    return int(value) if value else default


def _float(name: str, default: float) -> float:
    value = _str(name)
    return float(value) if value else default


@dataclass
class Settings:
    # 模型平台（OpenAI 兼容接口）
    llm_base_url: str
    llm_api_key: str
    vision_model: str
    text_model: str
    json_mode: bool           # 平台支持 response_format=json_object 时可打开
    temperature: float
    recognize_max_tokens: int
    analyze_max_tokens: int

    # 服务端总耗时上限（秒）。比 B 端超时（60 / 120）略短，保证先返回 MODEL_TIMEOUT
    recognize_timeout: float
    analyze_timeout: float

    # 提示词文件（server/prompts/ 下）
    recognize_prompt: str
    analyze_prompt: str

    # Mock
    mock: bool
    require_client_credentials: bool
    mock_delay: float

    # 输入限制
    max_segments: int
    max_segment_bytes: int    # 单段图片解码后的大小上限
    max_body_bytes: int
    max_messages: int
    max_total_chars: int

    # 访问控制与其他
    access_token: str         # 非空时，请求须带 X-Access-Token 头
    cors_origins: list[str]
    cache_enabled: bool
    cache_dir: Path


def load_settings() -> Settings:
    api_key = _str("LLM_API_KEY")
    return Settings(
        llm_base_url=_str("LLM_BASE_URL"),
        llm_api_key=api_key,
        vision_model=_str("VISION_MODEL"),
        text_model=_str("TEXT_MODEL"),
        json_mode=_bool("LLM_JSON_MODE", False),
        temperature=_float("LLM_TEMPERATURE", 0.0),
        recognize_max_tokens=_int("RECOGNIZE_MAX_TOKENS", 4096),
        analyze_max_tokens=_int("ANALYZE_MAX_TOKENS", 8192),
        recognize_timeout=_float("RECOGNIZE_TIMEOUT", 55),
        analyze_timeout=_float("ANALYZE_TIMEOUT", 110),
        recognize_prompt=_str("RECOGNIZE_PROMPT", "recognize_v1.md"),
        analyze_prompt=_str("ANALYZE_PROMPT", "analyze_v1.md"),
        # 没配密钥时默认进入 mock，方便 B、C 直接跑起来
        mock=_bool("MOCK", not api_key),
        require_client_credentials=_bool("REQUIRE_CLIENT_CREDENTIALS", False),
        mock_delay=_float("MOCK_DELAY", 1.5),
        max_segments=_int("MAX_SEGMENTS", 8),
        max_segment_bytes=_int("MAX_SEGMENT_BYTES", 3 * 1024 * 1024),
        max_body_bytes=_int("MAX_BODY_BYTES", 20 * 1024 * 1024),
        max_messages=_int("MAX_MESSAGES", 200),
        max_total_chars=_int("MAX_TOTAL_CHARS", 30000),
        access_token=_str("ACCESS_TOKEN"),
        cors_origins=[o.strip() for o in _str("CORS_ORIGINS", "*").split(",") if o.strip()],
        cache_enabled=_bool("CACHE_ENABLED", True),
        cache_dir=Path(_str("CACHE_DIR") or SERVER_DIR / "cache"),
    )


settings = load_settings()


def check_settings() -> None:
    """非 mock 模式下，启动时检查必填配置。"""
    if settings.mock:
        return
    if settings.require_client_credentials:
        if not settings.llm_base_url:
            raise RuntimeError("REQUIRE_CLIENT_CREDENTIALS=1 时必须配置 LLM_BASE_URL")
        return
    missing = [
        name
        for name, value in [
            ("LLM_BASE_URL", settings.llm_base_url),
            ("LLM_API_KEY", settings.llm_api_key),
            ("VISION_MODEL", settings.vision_model),
            ("TEXT_MODEL", settings.text_model),
        ]
        if not value
    ]
    if missing:
        raise RuntimeError(f"MOCK=0 时必须配置：{', '.join(missing)}")
