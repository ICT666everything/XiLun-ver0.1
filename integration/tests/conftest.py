import os
from pathlib import Path
import sys

os.environ.update(MOCK="1", MOCK_DELAY="0", ACCESS_TOKEN="", CACHE_ENABLED="0", REQUIRE_CLIENT_CREDENTIALS="0")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "A_server"))
