"""启动同源 Web 页面和 AI 接口。"""

import argparse
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description="析论 Web 整合版")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--mock", action="store_true", help="使用内置案例")
    modes.add_argument("--live", action="store_true", help="使用访客在网页配置的真实模型")
    parser.add_argument("--host", default=os.getenv("HOST", "127.0.0.1"), help="监听地址；服务器部署通常使用 0.0.0.0")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()

    from dotenv import load_dotenv
    import uvicorn

    load_dotenv(ROOT / ".env")
    # 发版入口只接受访客在网页填写的凭据。
    os.environ["REQUIRE_CLIENT_CREDENTIALS"] = "1"
    os.environ["LLM_API_KEY"] = ""
    os.environ["CACHE_ENABLED"] = "0"
    os.environ.setdefault("MOCK", "0")
    # 长图实测会超过原服务的输出上限；只调整整合入口，保留显式配置。
    for name, value in {
        "RECOGNIZE_MAX_TOKENS": "8192",
        "ANALYZE_MAX_TOKENS": "12288",
    }.items():
        if not os.getenv(name, "").strip():
            os.environ[name] = value
    if args.mock:
        os.environ["MOCK"] = "1"
    elif args.live:
        os.environ["MOCK"] = "0"

    sys.path.insert(0, str(ROOT / "A_server"))
    from app.config import check_settings, settings

    if not os.getenv("RECOGNIZE_PROMPT", "").strip():
        settings.recognize_prompt = "recognize_v2.md"

    try:
        check_settings()
    except RuntimeError as error:
        parser.exit(1, str(error) + "\n请检查项目根目录 .env 中的 LLM_BASE_URL。\n")
    if not (ROOT / "web" / "dist" / "b_argument_graph.js").is_file():
        parser.exit(1, "请先运行 npm --prefix web ci 和 npm --prefix web run build。\n")

    mode = "Mock 固定案例" if settings.mock else "真实模型"
    print(
        f"析论 Web · {mode}\n"
        f"输出上限：识别 {settings.recognize_max_tokens} / 分析 {settings.analyze_max_tokens} token\n"
        f"监听地址：{args.host}:{args.port}\n按 Ctrl+C 停止。",
        flush=True,
    )
    from integration.main import app

    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
