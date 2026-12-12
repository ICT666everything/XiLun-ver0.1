import pytest
from fastapi.testclient import TestClient

from app import llm
from app.config import settings
from app.llm import ChatResult, parse_json
from app.main import app

client = TestClient(app)

IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
MSGS = [{"id": "m1", "speaker": "张三", "text": "用方案二"}, {"id": "m2", "speaker": "李四", "text": "跑不通"}]


def error_code(resp) -> str:
    return resp.json()["error"]["code"]


# ---------- mock 模式 ----------

def test_health():
    assert client.get("/api/health").json()["mock"] is True


def test_mock_recognize():
    r = client.post("/api/recognize", json={"segments": [IMG]})
    assert r.status_code == 200
    messages = r.json()["messages"]
    assert messages and set(messages[0]) == {"speaker", "text"}


def test_mock_analyze():
    r = client.post("/api/analyze", json={"messages": MSGS})
    assert r.status_code == 200
    data = r.json()
    assert {"topics", "units", "relations", "chatterMessageIds"} <= set(data)
    assert "from" in data["relations"][0]


def test_mock_error_header():
    r = client.post("/api/analyze", json={"messages": MSGS}, headers={"X-Mock-Error": "MODEL_TIMEOUT"})
    assert r.status_code == 504 and error_code(r) == "MODEL_TIMEOUT"


# ---------- 输入校验 ----------

@pytest.mark.parametrize(
    "body, code",
    [
        ({"segments": []}, "BAD_REQUEST"),
        ({"segments": ["not-an-image"]}, "BAD_REQUEST"),
        ({"segments": [IMG] * 9}, "TOO_LARGE"),
        ({}, "BAD_REQUEST"),
    ],
)
def test_recognize_input_errors(body, code):
    assert error_code(client.post("/api/recognize", json=body)) == code


def test_analyze_input_errors():
    assert error_code(client.post("/api/analyze", json={"messages": []})) == "BAD_REQUEST"
    too_many = [{"id": f"m{i}", "speaker": "a", "text": "b"} for i in range(201)]
    r = client.post("/api/analyze", json={"messages": too_many})
    assert r.status_code == 413 and error_code(r) == "TOO_LARGE"
    dup = [MSGS[0], MSGS[0]]
    assert error_code(client.post("/api/analyze", json={"messages": dup})) == "BAD_REQUEST"
    assert error_code(client.post("/api/analyze", json={"messages": [{"id": "m1"}]})) == "BAD_REQUEST"


def test_access_token(monkeypatch):
    monkeypatch.setattr(settings, "access_token", "secret")
    assert error_code(client.post("/api/analyze", json={"messages": MSGS})) == "UNAUTHORIZED"
    r = client.post("/api/analyze", json={"messages": MSGS}, headers={"X-Access-Token": "secret"})
    assert r.status_code == 200


def test_cors_header_on_error():
    r = client.post("/api/analyze", json={"messages": []}, headers={"Origin": "http://localhost:5173"})
    assert r.headers.get("access-control-allow-origin")


# ---------- 真实模式（模型调用替换成假的） ----------

@pytest.fixture
def real_mode(monkeypatch):
    monkeypatch.setattr(settings, "mock", False)
    monkeypatch.setattr(settings, "text_model", "fake-text")
    monkeypatch.setattr(settings, "vision_model", "fake-vision")
    calls = []

    def install(*outputs, finish="stop"):
        async def fake_chat(model, messages, *, timeout, max_tokens):
            calls.append(messages)
            text = outputs[min(len(calls), len(outputs)) - 1]
            return ChatResult(text=text, finish_reason=finish, prompt_tokens=10, completion_tokens=10)
        monkeypatch.setattr(llm, "chat", fake_chat)
        return calls

    return install


def test_real_analyze_expands_model_output(real_mode):
    calls = real_mode(
        '```json\n{"topics":[["t1","方案"]],"units":[["u1","t1","claim","用方案二",["m1"]],'
        '["u2","t1","rebuttal","跑不通",["m2"]]],"relations":[["u2","u1","attack"]]}\n```'
    )
    r = client.post("/api/analyze", json={"messages": MSGS})
    assert r.status_code == 200
    data = r.json()
    assert data["relations"] == [{"id": "r1", "from": "u2", "to": "u1", "type": "attack"}]
    assert data["units"][1]["speaker"] == "李四"
    # 消息按 [id] 发言人：内容 的格式发给模型
    assert "[m1] 张三：用方案二" in calls[0][1]["content"]


def test_real_analyze_retries_once_then_fails(real_mode):
    calls = real_mode("不是 JSON", '{"units": []}')
    assert client.post("/api/analyze", json={"messages": MSGS}).status_code == 200
    assert len(calls) == 2

    calls.clear()
    real_mode("不是 JSON")
    r = client.post("/api/analyze", json={"messages": MSGS})
    assert error_code(r) == "MODEL_BAD_OUTPUT"


def test_real_analyze_truncated(real_mode):
    real_mode('{"units": [', finish="length")
    assert error_code(client.post("/api/analyze", json={"messages": MSGS})) == "MODEL_BAD_OUTPUT"


def test_real_recognize_cleans_output(real_mode):
    calls = real_mode(
        '{"messages":[{"speaker":"张三","text":"你好"},{"speaker":"张三","text":"你好"},'
        '{"speaker":"","text":"无名"},{"speaker":"我","text":"  "}]}'
    )
    r = client.post("/api/recognize", json={"segments": [IMG, IMG]})
    assert r.json()["messages"] == [{"speaker": "张三", "text": "你好"}, {"speaker": "未知", "text": "无名"}]
    content = calls[0][1]["content"]
    assert sum(1 for c in content if c["type"] == "image_url") == 2


def test_parse_json_variants():
    assert parse_json('{"a": 1}') == {"a": 1}
    assert parse_json('<think>想一想 {"x":0}</think>结果：{"a": 1}') == {"a": 1}
    assert parse_json('```json\n{"a": [1, 2,]}\n```') == {"a": [1, 2]}
    assert parse_json("没有 JSON") is None
    assert parse_json("") is None
