import type { Analysis, Message } from './b_argument_graph.js';
export interface BuiltinExample { id: string; title: string; messages: Message[]; analysis: Analysis; }
export const BUILTIN_EXAMPLES: BuiltinExample[] = [
  {
    "id": "technical-route",
    "title": "技术路线选择",
    "messages": [
      {
        "id": "m1",
        "speaker": "张三",
        "text": "我觉得应该用方案二",
        "imageIndex": 0
      },
      {
        "id": "m2",
        "speaker": "李四",
        "text": "方案二去年确实跑通过",
        "imageIndex": 0
      },
      {
        "id": "m3",
        "speaker": "王五",
        "text": "今年换了云平台，去年的环境不能直接复用",
        "imageIndex": 1
      },
      {
        "id": "m4",
        "speaker": "张三",
        "text": "那这个前提需要重新验证",
        "imageIndex": 1
      }
    ],
    "analysis": {
      "topics": [
        {
          "id": "t1",
          "title": "技术路线选择"
        }
      ],
      "units": [
        {
          "id": "u1",
          "topicId": "t1",
          "type": "claim",
          "text": "应该采用方案二",
          "speaker": "张三",
          "messageIds": [
            "m1"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u2",
          "topicId": "t1",
          "type": "evidence",
          "text": "方案二去年运行通过",
          "speaker": "李四",
          "messageIds": [
            "m2"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u3",
          "topicId": "t1",
          "type": "assumption",
          "text": "去年的运行环境今年仍然可以复用",
          "speaker": "张三",
          "messageIds": [],
          "origin": "ai",
          "inferred": true,
          "confirmed": false
        },
        {
          "id": "u4",
          "topicId": "t1",
          "type": "rebuttal",
          "text": "今年换了云平台，去年的环境不能直接复用",
          "speaker": "王五",
          "messageIds": [
            "m3"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        }
      ],
      "relations": [
        {
          "id": "r1",
          "from": "u2",
          "to": "u1",
          "type": "support"
        },
        {
          "id": "r2",
          "from": "u3",
          "to": "u1",
          "type": "support"
        },
        {
          "id": "r3",
          "from": "u4",
          "to": "u3",
          "type": "undermine"
        }
      ],
      "chatterMessageIds": [
        "m4"
      ]
    }
  },
  {
    "id": "topic-selection",
    "title": "小组选题之争",
    "messages": [
      {
        "id": "m1",
        "speaker": "成员A",
        "text": "建议选择校园节能课题"
      },
      {
        "id": "m2",
        "speaker": "成员A",
        "text": "学校已经开放了能耗数据"
      },
      {
        "id": "m3",
        "speaker": "成员B",
        "text": "我担心选题太普通"
      }
    ],
    "analysis": {
      "topics": [
        {
          "id": "t1",
          "title": "小组选题之争"
        }
      ],
      "units": [
        {
          "id": "u1",
          "topicId": "t1",
          "type": "claim",
          "text": "选择校园节能课题",
          "speaker": "成员A",
          "messageIds": [
            "m1"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u2",
          "topicId": "t1",
          "type": "evidence",
          "text": "学校已开放能耗数据",
          "speaker": "成员A",
          "messageIds": [
            "m2"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u3",
          "topicId": "t1",
          "type": "rebuttal",
          "text": "选题可能缺乏新意",
          "speaker": "成员B",
          "messageIds": [
            "m3"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        }
      ],
      "relations": [
        {
          "id": "r1",
          "from": "u2",
          "to": "u1",
          "type": "support"
        },
        {
          "id": "r2",
          "from": "u3",
          "to": "u1",
          "type": "attack"
        }
      ],
      "chatterMessageIds": []
    }
  },
  {
    "id": "schedule-review",
    "title": "项目排期与分工",
    "messages": [
      {
        "id": "m1",
        "speaker": "成员A",
        "text": "本周五可以完成全部功能"
      },
      {
        "id": "m2",
        "speaker": "成员B",
        "text": "周五无法交付，后端接口尚未完成"
      },
      {
        "id": "m3",
        "speaker": "成员B",
        "text": "接口联调预计还需要三个工作日"
      },
      {
        "id": "m4",
        "speaker": "成员C",
        "text": "建议先由我完成演示页面"
      },
      {
        "id": "m5",
        "speaker": "成员C",
        "text": "离线案例和设计稿已经齐备"
      }
    ],
    "analysis": {
      "topics": [
        {
          "id": "t1",
          "title": "交付排期"
        },
        {
          "id": "t2",
          "title": "页面分工"
        }
      ],
      "units": [
        {
          "id": "u1",
          "topicId": "t1",
          "type": "claim",
          "text": "本周五完成全部功能",
          "speaker": "成员A",
          "messageIds": [
            "m1"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u2",
          "topicId": "t1",
          "type": "rebuttal",
          "text": "后端未就绪，周五无法交付",
          "speaker": "成员B",
          "messageIds": [
            "m2"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u3",
          "topicId": "t1",
          "type": "evidence",
          "text": "接口联调还需要三个工作日",
          "speaker": "成员B",
          "messageIds": [
            "m3"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u4",
          "topicId": "t2",
          "type": "claim",
          "text": "成员C先完成演示页面",
          "speaker": "成员C",
          "messageIds": [
            "m4"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        },
        {
          "id": "u5",
          "topicId": "t2",
          "type": "evidence",
          "text": "离线案例与设计稿已齐备",
          "speaker": "成员C",
          "messageIds": [
            "m5"
          ],
          "origin": "ai",
          "inferred": false,
          "confirmed": true
        }
      ],
      "relations": [
        {
          "id": "r1",
          "from": "u2",
          "to": "u1",
          "type": "attack"
        },
        {
          "id": "r2",
          "from": "u3",
          "to": "u2",
          "type": "support"
        },
        {
          "id": "r3",
          "from": "u5",
          "to": "u4",
          "type": "support"
        }
      ],
      "chatterMessageIds": []
    }
  }
];
