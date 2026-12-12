"""复用 AI 端点与前端文件，在同一个本地地址运行。"""

import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware

from app import main as backend
from app.config import SERVER_DIR, settings
from app.errors import AppError
from app.schemas import Analysis, AnalyzeRequest
from app.validate import build_analysis

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
FRONTEND_EXAMPLE = json.loads((WEB / "fixtures" / "b_argument_graph_example.json").read_text(encoding="utf-8"))
BACKEND_MESSAGES = json.loads((SERVER_DIR / "fixtures" / "messages.json").read_text(encoding="utf-8"))

app = FastAPI(
    title="析论 Web 整合版",
    lifespan=backend.lifespan,
    exception_handlers=backend.app.exception_handlers,
)
app.add_middleware(BaseHTTPMiddleware, dispatch=backend.limit_body_size)


@app.post("/api/analyze", response_model=Analysis, dependencies=backend.guards)
async def analyze(req: AnalyzeRequest) -> Analysis:
    # 原端点统一执行输入检查，真实模式继续走其模型调用和输出校验。
    result = await backend.analyze_endpoint(req)
    if not settings.mock:
        return result

    examples = [
        (BACKEND_MESSAGES, result.model_dump(by_alias=True)),
        (FRONTEND_EXAMPLE["messages"], FRONTEND_EXAMPLE["analysis"]),
    ]
    texts = [message.text for message in req.messages]
    for source, analysis in examples:
        if texts == [message["text"] for message in source]:
            # 消息 id 和显示名由 B 决定。按原文匹配后重新绑定其来源。
            ids = {
                message.get("id", f"m{index}"): req.messages[index - 1].id
                for index, message in enumerate(source, 1)
            }
            raw = {
                **analysis,
                "units": [
                    {**unit, "messageIds": [ids[mid] for mid in unit["messageIds"]]}
                    for unit in analysis["units"]
                ],
            }
            mapped, _ = build_analysis(raw, req.messages)
            return mapped
    raise AppError(
        "BAD_REQUEST",
        "当前是 Mock 固定案例模式，请使用“填入示例文字”或 demo/示例讨论.txt。"
        "自定义内容需配置模型后以 --live 启动。",
    )


# 识别、健康检查和各自的访问校验直接复用原有 API 路由。
for route in backend.app.routes:
    if getattr(route, "path", "").startswith("/api/") and route.path != "/api/analyze":
        app.router.routes.append(route)


@app.get("/health")
async def health():
    return {
        "service": "argument-graph-integrated",
        "mode": "mock" if settings.mock else "upstream",
        "mock": settings.mock,
        "requiresClientModelConfig": settings.require_client_credentials and not settings.mock,
    }


@app.get("/", include_in_schema=False)
@app.get("/交互原型.html", include_in_schema=False)
async def index():
    return FileResponse(WEB / "交互原型.html", headers={"Cache-Control": "no-cache"})


@app.get("/harness.html", include_in_schema=False)
async def harness():
    return FileResponse(WEB / "harness.html", headers={"Cache-Control": "no-cache"})


@app.get("/sw.js", include_in_schema=False)
async def service_worker():
    return FileResponse(WEB / "sw.js", headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})


app.mount("/dist", StaticFiles(directory=WEB / "dist"), name="dist")
app.mount("/fixtures", StaticFiles(directory=WEB / "fixtures"), name="fixtures")
app.mount("/demo", StaticFiles(directory=ROOT / "demo"), name="demo")
