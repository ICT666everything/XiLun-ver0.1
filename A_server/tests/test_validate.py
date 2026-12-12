import json

from app.config import SERVER_DIR
from app.schemas import Analysis, Message
from app.validate import RELATION_RULES, build_analysis, relation_allowed


def msgs(n: int) -> list[Message]:
    return [Message(id=f"m{i}", speaker=f"S{i}", text=f"消息{i}") for i in range(1, n + 1)]


def by_text(a: Analysis) -> dict[str, str]:
    return {u.text: u.id for u in a.units}


def test_basic_expand():
    raw = {
        "topics": [["t1", "选题"]],
        "units": [
            ["u1", "t1", "claim", "做方案二", ["m1"]],
            ["u2", "t1", "evidence", "去年跑通过", ["m2"]],
            ["u3", "t1", "assumption", "环境没变", []],
            ["u4", "t1", "rebuttal", "换了云平台", ["m3"]],
        ],
        "relations": [["u2", "u1", "support"], ["u3", "u1", "support"], ["u4", "u3", "undermine"]],
    }
    a, dropped = build_analysis(raw, msgs(4))
    assert dropped == {}
    assert [t.title for t in a.topics] == ["选题"]
    assumption = a.units[2]
    assert assumption.inferred and not assumption.confirmed
    assert assumption.speaker == "S1"  # 取所依附主张的发言人
    assert all(u.origin == "ai" for u in a.units)
    assert a.units[0].confirmed and not a.units[0].inferred
    assert [r.id for r in a.relations] == ["r1", "r2", "r3"]
    assert a.chatter_message_ids == ["m4"]


def test_json_uses_camel_case_and_from():
    raw = {"topics": [["t1", "x"]], "units": [["u1", "t1", "claim", "a", ["m1"]], ["u2", "t1", "evidence", "b", ["m2"]]],
           "relations": [["u2", "u1", "support"]]}
    a, _ = build_analysis(raw, msgs(2))
    data = a.model_dump(by_alias=True)
    assert set(data) == {"topics", "units", "relations", "chatterMessageIds"}
    assert set(data["units"][0]) == {"id", "topicId", "type", "text", "speaker", "messageIds", "origin", "inferred", "confirmed"}
    assert data["relations"][0] == {"id": "r1", "from": "u2", "to": "u1", "type": "support"}


def test_relation_rules_table():
    # 接口约定 3.3 节，逐条核对
    assert relation_allowed("support", "evidence", "claim")
    assert relation_allowed("support", "assumption", "claim")
    assert relation_allowed("support", "claim", "claim")
    assert relation_allowed("support", "evidence", "rebuttal")
    assert relation_allowed("attack", "rebuttal", "claim")
    assert relation_allowed("attack", "rebuttal", "rebuttal")
    assert relation_allowed("undermine", "rebuttal", "evidence")
    assert relation_allowed("undermine", "rebuttal", "assumption")

    assert not relation_allowed("support", "rebuttal", "claim")
    assert not relation_allowed("support", "evidence", "evidence")
    assert not relation_allowed("attack", "evidence", "claim")
    assert not relation_allowed("attack", "rebuttal", "evidence")
    assert not relation_allowed("undermine", "rebuttal", "claim")
    assert not relation_allowed("undermine", "evidence", "assumption")
    assert set(RELATION_RULES) == {"support", "attack", "undermine"}


def test_drops_invalid_relations():
    raw = {
        "topics": [["t1", "A"], ["t2", "B"]],
        "units": [
            ["u1", "t1", "claim", "c1", ["m1"]],
            ["u2", "t1", "evidence", "e1", ["m2"]],
            ["u3", "t1", "rebuttal", "r1", ["m3"]],
            ["u4", "t2", "claim", "c2", ["m4"]],
        ],
        "relations": [
            ["u2", "u1", "support"],     # 合法
            ["u1", "u2", "attack"],      # 重复的一对 + 违反约束
            ["u3", "u1", "undermine"],   # undermine 不能指向主张
            ["u3", "u4", "attack"],      # 跨议题
            ["u3", "u3", "attack"],      # 自环
            ["u9", "u1", "support"],     # 不存在的单元
            ["u3", "u1", "反对"],         # 未知类型
            ["u3", "u1", "attack"],      # 合法
            ["u3", "u1", "attack"],      # 重复
        ],
    }
    a, dropped = build_analysis(raw, msgs(4))
    assert [(r.from_, r.to, r.type) for r in a.relations] == [("u2", "u1", "support"), ("u3", "u1", "attack")]
    assert dropped == {
        "relation_violates_rule": 2,
        "relation_cross_topic": 1,
        "relation_self": 1,
        "relation_unknown_unit": 1,
        "relation_bad_type": 1,
        "relation_duplicate": 1,
    }


def test_duplicate_pair_check_is_direction_insensitive():
    raw = {
        "topics": [["t1", "A"]],
        "units": [["u1", "t1", "rebuttal", "a", ["m1"]], ["u2", "t1", "rebuttal", "b", ["m2"]]],
        "relations": [["u1", "u2", "attack"], ["u2", "u1", "attack"]],
    }
    a, dropped = build_analysis(raw, msgs(2))
    assert len(a.relations) == 1
    assert dropped == {"relation_duplicate": 1}


def test_drops_invalid_units():
    raw = {
        "topics": [["t1", "A"], ["t2", "B"]],
        "units": [
            ["u1", "t1", "claim", "ok", ["m1"]],
            ["u1", "t1", "claim", "重复 id", ["m2"]],
            ["u2", "t1", "opinion", "类型错", ["m2"]],
            ["u3", "t1", "claim", "", ["m2"]],
            ["u4", "t9", "claim", "多议题时议题不存在", ["m2"]],
            ["u5", "t1", "evidence", "没有出处", ["m99"]],
        ],
        "relations": [],
    }
    a, dropped = build_analysis(raw, msgs(2))
    assert [u.text for u in a.units] == ["ok"]
    assert dropped == {
        "unit_bad_id": 1, "unit_bad_type": 1, "unit_empty_text": 1, "unit_bad_topic": 1, "unit_no_source": 1,
    }
    # 没有单元的议题不输出
    assert [t.title for t in a.topics] == ["A"]


def test_orphan_assumption_removed_with_its_relations():
    raw = {
        "topics": [["t1", "A"]],
        "units": [
            ["u1", "t1", "claim", "c", ["m1"]],
            ["u2", "t1", "assumption", "没有连到主张", []],
            ["u3", "t1", "rebuttal", "攻击孤立假设", ["m2"]],
        ],
        "relations": [["u3", "u2", "undermine"]],
    }
    a, dropped = build_analysis(raw, msgs(2))
    assert [u.text for u in a.units] == ["c", "攻击孤立假设"]
    assert a.relations == []
    assert dropped == {"assumption_orphan": 1}


def test_tolerant_parsing():
    # 对象形式、中文类型名、数字消息 id、缺失议题
    raw = {
        "units": [
            {"id": "a", "type": "主张", "text": "c", "messageIds": [1, "m1"]},
            {"id": "b", "type": "论据", "text": "e", "messageIds": "m2"},
        ],
        "relations": [{"from": "b", "to": "a", "type": "支持"}],
    }
    a, dropped = build_analysis(raw, msgs(2))
    assert dropped == {}
    assert len(a.topics) == 1 and a.topics[0].id == "t1"
    assert [u.id for u in a.units] == ["u1", "u2"]
    assert a.units[0].message_ids == ["m1"]
    assert a.units[1].message_ids == ["m2"]
    assert a.relations[0].from_ == "u2" and a.relations[0].to == "u1"


def test_empty_and_garbage():
    a, _ = build_analysis({"topics": [], "units": [], "relations": []}, msgs(3))
    assert a.units == [] and a.topics == [] and a.chatter_message_ids == ["m1", "m2", "m3"]
    a, _ = build_analysis({"topics": "x", "units": [None, 1, []], "relations": None}, msgs(1))
    assert a.units == []


def test_ids_renumbered_contiguously():
    raw = {
        "topics": [["x", "A"], ["y", "B"]],
        "units": [["u7", "y", "claim", "c", ["m1"]], ["u2", "y", "evidence", "e", ["m2"]]],
        "relations": [["u2", "u7", "support"]],
    }
    a, _ = build_analysis(raw, msgs(2))
    assert [t.id for t in a.topics] == ["t1"] and a.topics[0].title == "B"
    assert [u.id for u in a.units] == ["u1", "u2"]
    assert a.relations[0].from_ == "u2" and a.relations[0].to == "u1"


def test_mock_fixture_is_valid():
    """mock 数据本身必须合规：转成精简格式再校验一遍，结果应完全不变。"""
    fixture = json.loads((SERVER_DIR / "fixtures" / "analysis.json").read_text(encoding="utf-8"))
    messages = [
        Message(id=f"m{i}", speaker=m["speaker"], text=m["text"])
        for i, m in enumerate(json.loads((SERVER_DIR / "fixtures" / "messages.json").read_text(encoding="utf-8")), 1)
    ]
    compact = {
        "topics": [[t["id"], t["title"]] for t in fixture["topics"]],
        "units": [[u["id"], u["topicId"], u["type"], u["text"], u["messageIds"]] for u in fixture["units"]],
        "relations": [[r["from"], r["to"], r["type"]] for r in fixture["relations"]],
    }
    a, dropped = build_analysis(compact, messages)
    assert dropped == {}
    assert a.model_dump(by_alias=True) == Analysis.model_validate(fixture).model_dump(by_alias=True)
