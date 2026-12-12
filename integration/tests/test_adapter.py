import json
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.config import settings
from app.llm import ChatResult
from integration.main import app

ROOT = Path(__file__).resolve().parents[2]
client = TestClient(app)
IMAGE = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="


def test_screenshot_pipeline_preserves_sources_and_names():
    response = client.post("/api/recognize", json={"segments": [IMAGE]})
    assert response.status_code == 200
    numbered = [
        {"id": f"custom-{i}", "speaker": "成员 " + row["speaker"], "text": row["text"]}
        for i, row in enumerate(response.json()["messages"], 1)
    ]
    response = client.post("/api/analyze", json={"messages": numbered})
    assert response.status_code == 200
    result = response.json()
    sources = {message["id"]: message for message in numbered}
    assert len(result["units"]) == 14
    assert len(result["relations"]) == 10
    for unit in result["units"]:
        assert set(unit["messageIds"]) <= sources.keys()
        if unit["messageIds"]:
            assert unit["speaker"] == sources[unit["messageIds"][0]]["speaker"]
    assert set(result["chatterMessageIds"]) <= sources.keys()


def test_existing_frontend_sample_maps_message_ids():
    example = json.loads((ROOT / "web/fixtures/b_argument_graph_example.json").read_text())
    messages = [{**row, "id": "new-" + row["id"]} for row in example["messages"]]
    response = client.post("/api/analyze", json={"messages": messages})
    assert response.status_code == 200
    result = response.json()
    assert len(result["units"]) == 4
    assert result["units"][0]["messageIds"] == ["new-m1"]
    assert result["chatterMessageIds"] == ["new-m4"]


def test_custom_input_in_mock_reports_fixed_sample_mode():
    response = client.post("/api/analyze", json={"messages": [{"id": "m1", "speaker": "甲", "text": "早上好"}]})
    assert response.status_code == 400
    assert "Mock" in response.json()["error"]["message"]


def test_original_input_checks_and_error_header_are_used():
    assert client.post("/api/analyze", json={"messages": []}).status_code == 400
    messages = [{"id": "same", "speaker": "甲", "text": "消息"}] * 2
    assert client.post("/api/analyze", json={"messages": messages}).status_code == 400
    response = client.post("/api/recognize", json={"segments": [IMAGE]}, headers={"X-Mock-Error": "MODEL_TIMEOUT"})
    assert response.status_code == 504
    assert response.json()["error"]["code"] == "MODEL_TIMEOUT"


def test_frontend_and_health_share_the_api_origin():
    assert client.get("/health").json()["mode"] == "mock"
    assert client.get("/api/health").json()["mock"] is True
    for path in ("/", "/交互原型.html", "/dist/b_argument_graph.js", "/sw.js", "/demo/示例讨论.txt"):
        assert client.get(path).status_code == 200
    for path in ("/.env", "/A_server/.env", "/web/package.json", "/source-manifest.json"):
        assert client.get(path).status_code == 404


def test_live_mode_calls_existing_model_layer(monkeypatch):
    import app.llm as llm

    monkeypatch.setattr(settings, "mock", False)
    monkeypatch.setattr(settings, "cache_enabled", False)
    calls = []

    async def fake_chat(model, messages, **kwargs):
        calls.append(messages)
        content = messages[-1]["content"]
        output = (
            {"messages": [{"speaker": "甲", "text": "我建议提前排练"}]}
            if isinstance(content, list)
            else {
                "topics": [["t1", "排练"]],
                "units": [["u1", "t1", "claim", "提前排练", ["custom-id"]]],
                "relations": [],
            }
        )
        return ChatResult(json.dumps(output), "stop", 0, 0)

    monkeypatch.setattr(llm, "chat", fake_chat)
    assert client.get("/health").json()["mode"] == "upstream"
    recognized = client.post("/api/recognize", json={"segments": [IMAGE]}).json()["messages"]
    response = client.post("/api/analyze", json={"messages": [{"id": "custom-id", **recognized[0]}]})
    assert response.status_code == 200
    assert response.json()["units"][0]["messageIds"] == ["custom-id"]
    assert response.json()["units"][0]["text"] == "提前排练"
    assert len(calls) == 2


def test_each_live_request_requires_its_own_model_key(monkeypatch):
    import app.llm as llm

    monkeypatch.setattr(settings, "mock", False)
    monkeypatch.setattr(settings, "require_client_credentials", True)
    monkeypatch.setattr(settings, "llm_api_key", "server-fallback-must-not-be-used")
    monkeypatch.setattr(settings, "cache_enabled", False)
    calls = []
    opened = []
    closed = []

    class FakeClient:
        def __init__(self, *, api_key, **kwargs):
            assert api_key in {"user-owned-key", "another-user-key"}
            self.api_key = api_key
            opened.append(api_key)
            self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

        async def create(self, model, messages, **kwargs):
            calls.append((model, self.api_key))
            content = messages[-1]["content"]
            output = (
                {"messages": [{"speaker": "甲", "text": "自己的模型请求"}]}
                if isinstance(content, list)
                else {
                    "topics": [["t1", "测试"]],
                    "units": [["u1", "t1", "claim", "测试观点", ["custom-id"]]],
                    "relations": [],
                }
            )
            choice = SimpleNamespace(message=SimpleNamespace(content=json.dumps(output)), finish_reason="stop")
            return SimpleNamespace(choices=[choice], usage=None)

        async def close(self):
            closed.append(self.api_key)

    monkeypatch.setattr(llm, "AsyncOpenAI", FakeClient)
    monkeypatch.setattr(llm, "_client", None)
    missing = client.post("/api/recognize", json={"segments": [IMAGE]})
    assert missing.status_code == 428
    assert missing.json()["error"]["code"] == "MODEL_CONFIG_REQUIRED"
    assert "API Key" in missing.json()["error"]["message"]
    assert opened == []

    headers = {
        "X-Model-API-Key": "user-owned-key",
        "X-Vision-Model": "user-vision-model",
        "X-Text-Model": "user-text-model",
    }
    ok = client.post("/api/recognize", json={"segments": [IMAGE]}, headers=headers)
    assert ok.status_code == 200
    assert calls == [("user-vision-model", "user-owned-key")]
    analysis = client.post(
        "/api/analyze",
        json={"messages": [{"id": "custom-id", "speaker": "甲", "text": "测试观点"}]},
        headers={**headers, "X-Model-API-Key": "another-user-key"},
    )
    assert analysis.status_code == 200
    assert analysis.json()["units"][0]["text"] == "测试观点"
    assert calls[-1] == ("user-text-model", "another-user-key")
    assert opened == closed == ["user-owned-key", "another-user-key"]
    assert llm._client is None
