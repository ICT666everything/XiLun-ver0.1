"""Per-request model credentials supplied by the current browser session."""

from contextvars import ContextVar, Token
from dataclasses import dataclass


@dataclass(frozen=True)
class ClientModelConfig:
    api_key: str
    vision_model: str
    text_model: str


_active: ContextVar[ClientModelConfig | None] = ContextVar("active_client_model", default=None)


def set_client_model_config(config: ClientModelConfig) -> Token:
    return _active.set(config)


def reset_client_model_config(token: Token) -> None:
    _active.reset(token)


def get_client_model_config() -> ClientModelConfig | None:
    return _active.get()
