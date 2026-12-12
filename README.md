# 析论 · 观点溯源论证图谱助手

析论是一款帮助用户梳理群聊和会议讨论逻辑的 Web 应用。导入聊天截图或粘贴讨论文字后，可以核对发言、查看观点之间的关系，并从图谱节点回到对应原话。

## 使用流程

| 步骤 | 在网页上怎么做 |
| --- | --- |
| 导入讨论 | 上传一张长图或多张按时间顺序排列的截图，也可粘贴文字。文字建议每行使用“发言人：内容”的格式。 |
| 核对消息 | 检查自动编号的消息，可修改发言人和内容，也可删除无关消息。 |
| 查看图谱 | 按议题查看主张、论据、隐含假设和反驳，以及支持、直接反驳和攻击前提三类关系。可查看节点对应的原话、确认隐含假设，并编辑节点和连线。 |
| 导出结果 | 将当前图谱导出为 PNG，或通过浏览器打印将报告保存为 PDF。 |

**先体验演示。** 在侧栏点「首页」，再点「体验内置案例」。内置图谱无需 Key，可查看原话、编辑和导出。

**分析自己的讨论。** 在「模型设置」填写个人 API Key、视觉模型名和文本模型名，点击「保存并启用正式功能」。视觉模型负责截图识别，文本模型负责论证分析。粘贴文字时，消息解析和核对在浏览器完成，点击「开始分析」后才请求文本模型。

图谱中的「存疑」「前提存疑」等状态反映当前图谱里的支撑和反驳关系，供讨论复核。AI 推断的隐含假设需要人工确认。

## 本地启动

安装 **Python 3.12** 和 **Node.js 22 或更高版本**。在 VS Code 打开项目文件夹，然后在包含 `run.py` 的项目根目录运行对应系统的命令。

### Windows · PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd --prefix web ci
npm.cmd --prefix web run build
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe run.py --live
```

### Linux、macOS 或 WSL

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm --prefix web ci
npm --prefix web run build
[ -f .env ] || cp .env.example .env
.venv/bin/python run.py --live
```

启动后访问 <http://127.0.0.1:4173>。下次可直接执行各自代码块的最后一行。修改 TypeScript 后需再次执行前端构建命令。

## 模型设置与数据

- `.env` 中的 `LLM_BASE_URL` 由站点维护者配置，[配置模板](.env.example)预设华为云模型服务。用户在网页中填写该平台可用的个人 API Key 和两个模型名。
- Key 保存在当前浏览器标签页的会话中，可点击「清除我的 Key」。每次正式请求使用该访客的凭据，服务端关闭模型结果缓存。
- 截图和讨论文字会随正式请求转发至模型平台。消息和图谱可保存在当前浏览器中，以便刷新后继续编辑。

## 开发与测试

| 位置 | 职责 |
| --- | --- |
| [模型接口和提示词](A_server/) | 截图识别、论证分析和模型输出校验 |
| [图谱逻辑](web/src/) | 消息编号、相邻截图重叠消息合并、图谱编辑和状态计算 |
| [浏览器界面](web/) | 导入、核对、图谱展示、模型设置和报告导出 |
| [集成服务](integration/) | 在同一站点提供网页及 API |
| [演示素材](demo/) | 人工编写的示例讨论和截图 |

运行后可在 `/docs` 查看 API。主要入口是 `POST /api/recognize` 和 `POST /api/analyze`。

在 Linux、macOS 或 WSL 上完成安装和构建后，可在项目根目录运行以下测试。浏览器测试会启动本地 Mock 服务。

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pytest A_server/tests integration/tests
cd web
npx playwright install chromium
npm test
```

公开发布前由项目团队确认授权范围并补充 `LICENSE`。
