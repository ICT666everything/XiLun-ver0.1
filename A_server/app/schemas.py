"""与 B 的 web/src/core/types.ts 一一对应（接口约定第三节）。改字段必须两边同步。

Python 内部用 snake_case，JSON 进出一律 camelCase。
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

UnitType = Literal["claim", "evidence", "assumption", "rebuttal"]
RelationType = Literal["support", "attack", "undermine"]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---------- 3.1 消息 ----------

class Message(CamelModel):
    id: str
    speaker: str
    text: str
    image_index: int | None = None


# ---------- 3.2 分析结果 ----------

class Topic(CamelModel):
    id: str
    title: str


class Unit(CamelModel):
    id: str
    topic_id: str
    type: UnitType
    text: str
    speaker: str | None
    message_ids: list[str]
    origin: Literal["ai", "user"]
    inferred: bool
    confirmed: bool


class Relation(CamelModel):
    id: str
    from_: str = Field(alias="from")
    to: str
    type: RelationType


class Analysis(CamelModel):
    topics: list[Topic]
    units: list[Unit]
    relations: list[Relation]
    chatter_message_ids: list[str]


# ---------- 4.1 / 4.2 请求与响应 ----------

class RecognizeRequest(CamelModel):
    segments: list[str]


class RecognizedMessage(CamelModel):
    speaker: str
    text: str


class RecognizeResponse(CamelModel):
    messages: list[RecognizedMessage]


class AnalyzeRequest(CamelModel):
    messages: list[Message]
