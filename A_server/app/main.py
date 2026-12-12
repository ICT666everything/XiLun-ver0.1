"""FastAPI 入口。启动：cd server && .venv/bin/uvicorn app.main:app --reload --port 8000"""

import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware

from .analyze import analyze
from .config import check_settings, settings
from .errors import ERRORS, AppError, error_response
from .recognize import recognize
from .request_model import ClientModelConfig, reset_client_model_config, set_client_model_config
from .schemas import Analysis, AnalyzeRequest, RecognizeRequest, RecognizeResponse

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("main")


@asynccontextmanager
async def lifespan(_: FastAPI):
    check_settings()
    log.info("started, mock=%s", settings.mock)
    yield


app = FastAPI(title="观点溯源论证图谱助手 · AI 服务", lifespan=lifespan)


async def limit_body_size(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > settings.max_body_bytes:
        return error_response(AppError("TOO_LARGE"))
    return await call_next(request)


# 后添加的中间件在外层：CORS 必须在最外层，浏览器才能读到 413 等错误响应
app.add_middleware(BaseHTTPMiddleware, dispatch=limit_body_size)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
async def handle_app_error(_: Request, err: AppError):
    return error_response(err)


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_: Request, err: RequestValidationError):
    first = err.errors()[0] if err.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", []) if p != "body")
    return error_response(AppError("BAD_REQUEST", f"请求格式错误：{where} {first.get('msg', '')}".strip()))


@app.exception_handler(Exception)
async def handle_unexpected(_: Request, err: Exception):
    log.exception("unexpected error")
    return error_response(AppError("INTERNAL_ERROR"))


def check_access(x_access_token: str | None = Header(default=None)) -> None:
    if settings.access_token and not secrets.compare_digest(
        (x_access_token or "").encode(), settings.access_token.encode()
    ):
        raise AppError("UNAUTHORIZED")


def mock_error(x_mock_error: str | None = Header(default=None)) -> None:
    """mock 模式下，请求头带 X-Mock-Error: MODEL_TIMEOUT 等，可让接口返回对应错误，方便 C 调错误提示。"""
    if settings.mock and x_mock_error:
        raise AppError(x_mock_error if x_mock_error in ERRORS else "INTERNAL_ERROR")


async def client_model_config(
    x_model_api_key: str | None = Header(default=None),
    x_vision_model: str | None = Header(default=None),
    x_text_model: str | None = Header(default=None),
):
    """Bind credentials to this request only; never fall back to a server key."""
    if settings.mock or not settings.require_client_credentials:
        yield
        return

    api_key = (x_model_api_key or "").strip()
    vision_model = (x_vision_model or "").strip()
    text_model = (x_text_model or "").strip()
    missing = [
        name for name, value in (
            ("API Key", api_key),
            ("视觉模型名", vision_model),
            ("文本模型名", text_model),
        ) if not value
    ]
    if missing:
        # Tell the user which non-secret fields did not arrive; never include key contents.
        raise AppError("MODEL_CONFIG_REQUIRED", "请求未收到：" + "、".join(missing) + "。请保存模型设置后刷新页面再试。")
    if len(api_key) > 4096 or any(ord(char) < 32 for char in api_key):
        raise AppError("BAD_REQUEST", "API Key 格式不正确")
    if any(not model or len(model) > 160 or any(ord(char) < 32 for char in model)
           for model in (vision_model, text_model)):
        raise AppError("BAD_REQUEST", "模型名称格式不正确")

    token = set_client_model_config(ClientModelConfig(api_key, vision_model, text_model))
    try:
        yield
    finally:
        reset_client_model_config(token)


guards = [Depends(check_access), Depends(mock_error), Depends(client_model_config)]


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "mock": settings.mock,
        "accessTokenRequired": bool(settings.access_token),
        "requiresClientModelConfig": settings.require_client_credentials and not settings.mock,
    }


@app.post("/api/recognize", response_model=RecognizeResponse, dependencies=guards)
async def recognize_endpoint(req: RecognizeRequest):
    if not req.segments:
        raise AppError("BAD_REQUEST", "segments 不能为空")
    if len(req.segments) > settings.max_segments:
        raise AppError("TOO_LARGE", f"单张截图最多切成 {settings.max_segments} 段")
    for seg in req.segments:
        if not seg.startswith("data:image/") or ";base64," not in seg[:64]:
            raise AppError("BAD_REQUEST", "segments 中每一项必须是 data:image/...;base64, 格式")
        if len(seg) * 3 // 4 > settings.max_segment_bytes:
            raise AppError("TOO_LARGE", "单段图片过大，请压缩后重试")

    messages = await recognize(req.segments)
    return RecognizeResponse(messages=messages)


@app.post("/api/analyze", response_model=Analysis, dependencies=guards)
async def analyze_endpoint(req: AnalyzeRequest):
    if not req.messages:
        raise AppError("BAD_REQUEST", "messages 不能为空")
    if len(req.messages) > settings.max_messages:
        raise AppError("TOO_LARGE", f"一次最多分析 {settings.max_messages} 条消息")
    if len({m.id for m in req.messages}) != len(req.messages):
        raise AppError("BAD_REQUEST", "消息 id 不能重复")
    if sum(len(m.text) for m in req.messages) > settings.max_total_chars:
        raise AppError("TOO_LARGE", f"消息总字数超过 {settings.max_total_chars}，请分段分析")

    return await analyze(req.messages)
