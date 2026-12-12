import os
import sys
from pathlib import Path

# 必须在导入 app 之前设置；load_dotenv 不会覆盖已有的环境变量
os.environ["MOCK"] = "1"
os.environ["MOCK_DELAY"] = "0"
os.environ["CACHE_ENABLED"] = "0"
os.environ["ACCESS_TOKEN"] = ""
os.environ["REQUIRE_CLIENT_CREDENTIALS"] = "0"

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
