"""提示词放在 server/prompts/ 下的文件里，每次请求重新读取，改完不用重启服务。"""

from .config import SERVER_DIR

PROMPT_DIR = SERVER_DIR / "prompts"


def load_prompt(name: str) -> str:
    return (PROMPT_DIR / name).read_text(encoding="utf-8")
