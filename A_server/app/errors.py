"""统一错误格式：{"error": {"code": ..., "message": ...}}（接口约定 4.3 节）。"""

from fastapi.responses import JSONResponse

# code -> (HTTP 状态码, 默认提示)
ERRORS: dict[str, tuple[int, str]] = {
    # 接口约定 4.3 节已有
    "TOO_LARGE": (413, "图片或消息数量超出限制，请减少后重试"),
    "MODEL_TIMEOUT": (504, "模型响应超时，请重试"),
    "MODEL_BAD_OUTPUT": (502, "模型输出无法解析，请重试"),
    "UPSTREAM_ERROR": (502, "模型服务暂时不可用，请稍后再试，或先体验内置示例"),
    # 新增，需同步到接口约定
    "BAD_REQUEST": (400, "请求格式错误"),
    "UNAUTHORIZED": (401, "访问口令错误"),
    "MODEL_CONFIG_REQUIRED": (428, "请先填写并保存你自己的 API Key 和模型配置"),
    "INTERNAL_ERROR": (500, "服务器内部错误，请重试"),
}


class AppError(Exception):
    def __init__(self, code: str, message: str | None = None):
        if code not in ERRORS:
            code = "INTERNAL_ERROR"
        self.code = code
        self.status, default = ERRORS[code]
        self.message = message or default
        super().__init__(f"{code}: {self.message}")


def error_response(err: AppError) -> JSONResponse:
    return JSONResponse(
        status_code=err.status,
        content={"error": {"code": err.code, "message": err.message}},
    )
