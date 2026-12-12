# 析论 · 观点溯源论证图谱助手

析论把群聊与会议记录整理成可追溯、可编辑的论证图谱。用户可以导入截图或粘贴文字，核对发言内容，查看主张、论据、反驳及其原话，最后导出图谱或报告。

## 本地运行

准备 Python 3.12 和 Node.js 22 或更高版本。以下命令适用于 Linux 和 macOS，在仓库根目录执行：

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix web ci
npm --prefix web run build
cp .env.example .env
.venv/bin/python run.py --live
```

浏览器访问 `http://127.0.0.1:4173`。进入「首页」即可体验内置案例。需要处理自己的记录时，在「模型设置」填写个人 API Key、视觉模型名和文本模型名，然后选择截图或粘贴讨论文字。截图或讨论文字会在正式请求时发送给模型平台。

`.env.example` 预设华为云模型接口。服务端通过 `LLM_BASE_URL` 配置平台地址。浏览器把访客凭据随相应请求发送给后端，后端转发给该平台。系统按访客配置使用模型，关闭服务端模型结果缓存。可在「模型设置」清除当前标签页的凭据。

只想查看内置演示时，也可跳过复制 `.env.example`，执行 `.venv/bin/python run.py --mock`。该启动模式的后端只返回配套的固定用例，浏览器内置演示可直接使用。

## 代码位置

| 文件或目录 | 用途 |
| --- | --- |
| `A_server/app/`、`A_server/prompts/` | 截图识别、论证分析、模型调用与输出校验 |
| `web/src/` | 消息编号、图谱规则、本地编辑和导出所用的数据 |
| `web/交互原型.html`、`web/sw.js` | 页面交互和演示页面的离线资源 |
| `integration/main.py`、`run.py` | 将网页和后端 API 放在同一个服务中 |
| `demo/` 和各模块的 `fixtures/` | 内置演示和自动化测试所用样例 |

启动后可访问 `/docs` 查看 API 文档。截图提交到 `POST /api/recognize`，返回发言人与消息文字。前端给消息编号后，将消息列表提交到 `POST /api/analyze`，得到议题、论证节点、关系和闲聊消息编号。正式模式的两个端点都接收 `X-Model-API-Key`、`X-Vision-Model` 和 `X-Text-Model` 请求头。

## 测试

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
npm --prefix web run build
.venv/bin/python -m pytest A_server/tests integration/tests
cd web
npx playwright install chromium
npm test
```

前端测试覆盖 TypeScript 类型、图谱规则、浏览器交互和截图到图谱的固定案例流程。测试用合成凭据和本地 Mock 服务，不产生模型费用。

## 发布

公开发布前由项目团队确认授权范围并补充 `LICENSE`。
