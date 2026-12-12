"""把模型输出的精简格式展开成完整的 Analysis，并丢弃所有不合规条目。

模型输出（数组形式，省 token）：
    {
      "topics":    [["t1", "议题标题"]],
      "units":     [["u1", "t1", "claim", "概括", ["m1"]]],
      "relations": [["u2", "u1", "support"]]
    }
也兼容模型偶尔输出的对象形式，如 {"id": "u1", "topicId": "t1", ...}。

这是纯函数，不调用模型，可以单独测试。
"""

from collections import Counter
from typing import Any

from .schemas import Analysis, Message, Relation, Topic, Unit

# 接口约定 3.3 节：关系类型 -> (允许的发起方类型, 允许的目标类型)
RELATION_RULES: dict[str, tuple[set[str], set[str]]] = {
    "support": ({"evidence", "assumption", "claim"}, {"claim", "rebuttal"}),
    "attack": ({"rebuttal"}, {"claim", "rebuttal"}),
    "undermine": ({"rebuttal"}, {"evidence", "assumption"}),
}

UNIT_TYPES = {
    "claim": "claim", "主张": "claim",
    "evidence": "evidence", "论据": "evidence",
    "assumption": "assumption", "假设": "assumption", "隐含假设": "assumption",
    "rebuttal": "rebuttal", "反驳": "rebuttal",
}

RELATION_TYPES = {
    "support": "support", "支持": "support",
    "attack": "attack", "直接反驳": "attack", "反驳": "attack",
    "undermine": "undermine", "攻击前提": "undermine",
}

DEFAULT_TOPIC_TITLE = "讨论议题"


def relation_allowed(rel_type: str, from_type: str, to_type: str) -> bool:
    rule = RELATION_RULES.get(rel_type)
    return rule is not None and from_type in rule[0] and to_type in rule[1]


def _field(item: Any, index: int, *names: str) -> Any:
    """数组形式按位置取值，对象形式按字段名取值。"""
    if isinstance(item, (list, tuple)):
        return item[index] if len(item) > index else None
    if isinstance(item, dict):
        for name in names:
            if name in item:
                return item[name]
    return None


def _text(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return ""


def build_analysis(raw: dict, messages: list[Message]) -> tuple[Analysis, dict[str, int]]:
    """返回 (分析结果, 丢弃统计)。丢弃统计只用于日志和调提示词。"""
    dropped: Counter[str] = Counter()
    msg_by_id = {m.id: m for m in messages}

    def norm_message_id(value: Any) -> str | None:
        s = _text(value)
        if s in msg_by_id:
            return s
        if f"m{s}" in msg_by_id:  # 模型把 "m3" 写成了 3
            return f"m{s}"
        return None

    # ---- 议题 ----
    topics: dict[str, str] = {}
    for item in _as_list(raw.get("topics")):
        tid = _text(_field(item, 0, "id"))
        title = _text(_field(item, 1, "title"))
        if not tid or tid in topics:
            dropped["topic_bad_id"] += 1
            continue
        topics[tid] = title or DEFAULT_TOPIC_TITLE

    # ---- 单元 ----
    units: dict[str, dict] = {}
    for item in _as_list(raw.get("units")):
        uid = _text(_field(item, 0, "id"))
        tid = _text(_field(item, 1, "topicId", "topic_id", "topic"))
        utype = UNIT_TYPES.get(_text(_field(item, 2, "type")).lower())
        text = _text(_field(item, 3, "text"))
        raw_mids = _field(item, 4, "messageIds", "message_ids", "messages")

        if not uid or uid in units:
            dropped["unit_bad_id"] += 1
            continue
        if utype is None:
            dropped["unit_bad_type"] += 1
            continue
        if not text:
            dropped["unit_empty_text"] += 1
            continue

        if tid not in topics:
            # 只有一个议题（或模型没给议题）时归入该议题；多个议题时无法判断，丢弃
            if len(topics) > 1:
                dropped["unit_bad_topic"] += 1
                continue
            if not topics:
                topics["_default"] = DEFAULT_TOPIC_TITLE
            tid = next(iter(topics))

        if not isinstance(raw_mids, list):
            raw_mids = [raw_mids] if raw_mids is not None else []
        mids: list[str] = []
        for v in raw_mids:
            mid = norm_message_id(v)
            if mid and mid not in mids:
                mids.append(mid)

        # 主张、论据、反驳必须能回溯到原话；隐含假设可以没有
        if utype != "assumption" and not mids:
            dropped["unit_no_source"] += 1
            continue

        units[uid] = {"topic": tid, "type": utype, "text": text, "mids": mids}

    # ---- 关系 ----
    relations: list[tuple[str, str, str]] = []
    seen_pairs: set[frozenset[str]] = set()
    for item in _as_list(raw.get("relations")):
        src = _text(_field(item, 0, "from", "source"))
        dst = _text(_field(item, 1, "to", "target"))
        rtype = RELATION_TYPES.get(_text(_field(item, 2, "type")).lower())

        if src not in units or dst not in units:
            dropped["relation_unknown_unit"] += 1
            continue
        if rtype is None:
            dropped["relation_bad_type"] += 1
            continue
        if src == dst:
            dropped["relation_self"] += 1
            continue
        if units[src]["topic"] != units[dst]["topic"]:
            dropped["relation_cross_topic"] += 1
            continue
        if not relation_allowed(rtype, units[src]["type"], units[dst]["type"]):
            dropped["relation_violates_rule"] += 1
            continue
        pair = frozenset((src, dst))
        if pair in seen_pairs:
            dropped["relation_duplicate"] += 1
            continue
        seen_pairs.add(pair)
        relations.append((src, dst, rtype))

    # ---- 没有依附任何主张的隐含假设，删掉 ----
    supporters = {src for src, _, rtype in relations if rtype == "support"}
    orphans = {uid for uid, u in units.items() if u["type"] == "assumption" and uid not in supporters}
    if orphans:
        dropped["assumption_orphan"] += len(orphans)
        for uid in orphans:
            del units[uid]
        relations = [r for r in relations if r[0] not in orphans and r[1] not in orphans]

    # ---- 发言人 ----
    for u in units.values():
        u["speaker"] = msg_by_id[u["mids"][0]].speaker if u["mids"] else None
    for uid, u in units.items():
        if u["type"] == "assumption":
            # 取它所依附主张的发言人
            target = next(dst for src, dst, rtype in relations if src == uid and rtype == "support")
            u["speaker"] = units[target]["speaker"]

    # ---- 重新编号并组装 ----
    used_topics = [tid for tid in topics if any(u["topic"] == tid for u in units.values())]
    topic_ids = {tid: f"t{i}" for i, tid in enumerate(used_topics, 1)}
    unit_ids = {uid: f"u{i}" for i, uid in enumerate(units, 1)}

    analysis = Analysis(
        topics=[Topic(id=topic_ids[tid], title=topics[tid]) for tid in used_topics],
        units=[
            Unit(
                id=unit_ids[uid],
                topic_id=topic_ids[u["topic"]],
                type=u["type"],
                text=u["text"],
                speaker=u["speaker"],
                message_ids=u["mids"],
                origin="ai",
                inferred=u["type"] == "assumption",
                confirmed=u["type"] != "assumption",
            )
            for uid, u in units.items()
        ],
        relations=[
            Relation(id=f"r{i}", from_=unit_ids[src], to=unit_ids[dst], type=rtype)
            for i, (src, dst, rtype) in enumerate(relations, 1)
        ],
        chatter_message_ids=[
            m.id for m in messages if not any(m.id in u["mids"] for u in units.values())
        ],
    )
    return analysis, dict(dropped)


def _as_list(value: Any) -> list:
    return value if isinstance(value, list) else []
