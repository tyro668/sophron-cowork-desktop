<p align="center"><img src="resources/logo.png" alt="九思助理标志" width="180" /></p>

<h1 align="center">九思助理 · sophron cowork</h1>

<p align="center">带有结构化数据工作台的本地桌面 Agent</p>

<p align="center"><a href="./readme.md">English</a> · <a href="#能做什么">项目能力</a> · <a href="#架构">架构</a> · <a href="#产品对比">产品对比</a> · <a href="#开始使用">开始使用</a> · <a href="#使用指南">使用指南</a></p>

九思助理是采用 MIT 许可证的 Electron 桌面应用。它把文件协作 Agent 和数据工作台放在一起：在电脑上导入和预览表格，编排可重复执行的数据清洗流程，得到结果表；同一个工作区还可使用 Skills、MCP 工具、定时任务、记忆和经授权的远程消息。模型推理可以使用自行配置的 API 服务、本机 Ollama、ChatGPT/Codex 订阅登录，或在可用时使用应用账号支持的内置模型服务。

应用运行在本地，**但“本地应用”不等于“完全不联网”**。模型调用、MCP 连接器、远程渠道、可选的云端表同步、账号登录和更新检查都可能访问外部服务。处理敏感数据前请阅读[数据与安全边界](#数据与安全边界)。

## 能做什么

### 用 Agent 处理工作区

- 选择工作区，让 Agent 读取、整理或创建文件；在会话中附加文件和图片，并查看流式回复、工具调用和 Trace。
- 在 DeepSeek、Moonshot、阿里云百炼/DashScope、Z.AI、Anthropic、OpenAI、OpenAI Codex 订阅、OpenRouter 和 Ollama 等预设之间选择。模型是否可用、具体能力和费用由所选服务决定；账号支持的内置模型是另一个选项。
- 使用随应用提供的 `pptx`、`docx`、`pdf`、`xlsx`、`skill-creator` Skills；添加项目级或全局 Skills，并在应用中管理。
- 通过 stdio、SSE 或 Streamable HTTP 连接 MCP 服务。预设包括 Chrome DevTools、Notion、软件开发工具和内置 GUI 操作服务。GUI 自动化需要系统权限及具备视觉能力的模型，不保证适用于所有应用。

### 做可复用的数据准备

- 将 Csv/TSV、Excel 文件或包含这类文件的文件夹导入为原始表，配置读取方式并预览行列。
- 用可视化流程画布或 Prep DSL 创建数据加工和结果表。算子包括筛选、字段选择与映射、去重、缺失值处理、类型转换、排序、关联、聚合、计算字段、透视/逆透视、集合操作、数组展开、行数限制和输出节点。
- 预览流程中的节点、运行数据加工并检查结果表。图形流程、DSL 和生成的计划都会归一化为带版本的类型化计划，保存或运行前检查图结构与字段规则。
- 让 Agent 通过与 UI 共用的命令服务列出、预览、导入和处理数据资源。需求分析可帮助生成待审阅的数据加工；生成的流程须通过校验才能执行。
- 按需连接 Personal Analysis/云端数据表 API，浏览或导入远程表，也可上传本地表。这是明确的外部数据通路，并非纯本地处理的一部分。

### 复用与触发任务

- 在桌面应用中配置一次性或周期性定时任务。它们复用本地会话运行时，到点执行需要电脑与应用保持运行。
- 启用记忆，在会话前检索相关上下文、会话后吸收有用信息，并在设置中查看和管理本地记忆。
- 启用远程控制后，可将飞书、钉钉、企业微信、Slack 或 Gateway WebSocket 入口的已授权消息路由为 Agent 会话。需要配置渠道、配对/鉴权，并保持桌面端运行。

## 架构

<p align="center"><img src="resources/sophron-architecture.png" alt="九思助理产品架构与系统交互 PNG 图：左侧为可选 Personal Analysis 云表服务，中间为 Electron 本地应用与 Agent、类型化数据工作流及 DuckDB，右侧为远程消息平台、模型与 MCP 服务、本地数据源；底部标示本地结果表、Agent 文件交付以及可选的云表回写闭环" width="100%" /></p>

图的三栏沿用历史图“云端 ↔ 本地产品 ↔ 本地数据源”的关系，但内容以当前代码为准。历史图中的 FineBI Next 是场景参考，仓库并没有硬编码 FineBI Next 接口；目前实现的是按服务地址配置的 Personal Analysis API。云表可经 API 导出 Csv，再导入本地原始表；本地表可在明确选择后导出 Csv，以 CREATE 或 REPLACE 模式上传到云端。云侧图表、看板、报表和发布属于所连接的外部系统，不能算作本应用的内置数据工作台能力。

桌面 React 工作台经 preload IPC 调用 Electron 主进程。`SessionManager` 管理会话队列、Trace 与权限；Agent 运行时组合模型路由、内置工具、MCP、Skills、记忆和数据工具。数据工作台与 Agent 数据工具共用 `DataCommandService`。本地 Csv/TSV、Excel 及文件夹，和选择导入的云表，都进入原始表通路；GUI、Prep DSL 与 AI 计划统一构建类型化工作流，先做图结构与字段规则校验，再由 DuckDB 执行。SQLite 存储会话、Trace、定时任务及数据元信息，DuckDB 存储实际表数据。数据加工生成可预览、可复用的结果表；Agent 还可通过工具与 Skills 交付文档类文件。模型、MCP 与远程消息是独立的按需外部边界，本机定时任务和远程消息最终仍进入本地会话运行时。

实现细节可从[开发文档入口](docs/development/README.md)、[数据工作区说明](docs/development/data-workspace.md)和 [Prep DSL 参考](docs/prep-dsl-reference.md)开始阅读。

## 产品对比

旧的“有/没有”对比容易误导：这三个产品都能使用工具与 Skills、执行周期任务，并可在满足权限和平台条件时操作浏览器或桌面。更重要的区别是**任务在哪里执行，以及结构化数据准备是不是产品内置的工作界面**。

| 维度           | 九思助理                                                          | Claude Cowork                                                                         | OpenClaw                                                                 |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 主要形态       | 本地 Electron 聊天 **加** 原始/结果表与数据加工工作台             | 覆盖网页、桌面和移动端的 Claude 任务工作区                                            | 自托管 Agent Gateway、消息渠道与工具体系                                 |
| 结构化数据准备 | 内置数据表、可视化流程与 Prep DSL、类型化校验、DuckDB 执行        | 可通过任务、插件和连接工具处理表格并交付文件；官方文档未介绍同类内置 Prep 画布/DSL    | 官方能力概览以通用工具/Skills/插件为主，未描述本项目这套数据加工流程界面 |
| 模型选择       | 自配 API、Ollama、Codex 订阅登录，或可用时使用账号支持的模型服务  | 付费 Claude 套餐中的 Claude 模型                                                      | 可配置模型提供商及运行策略                                               |
| 远程与定时入口 | 飞书、钉钉、企微、Slack/WebSocket；**本地**定时会话               | 跨设备会话/Dispatch 与定时任务；云端任务可在设备关机时运行，本地资源仍需 Desktop 在线 | Gateway 消息渠道及 cron/tasks/heartbeat；可在主机或符合条件的节点运行    |
| 桌面交互       | 内置 GUI 操作 MCP，受系统权限和模型能力限制                       | 在支持的套餐/平台中使用浏览器和 computer use                                          | 在已启用且受支持的主机/节点上使用浏览器与 computer 工具                  |
| 执行边界       | 工作区/路径检查；命令可选用 WSL2 或 Lima 隔离，失败时可能回退本机 | 云端隔离执行；经授权可访问桌面端连接的本地资源                                        | 可配置沙盒与工具策略；普通会话默认不开启沙盒                             |

此表比较的是**官方文档中的产品默认界面和运行方式**，不表示其他产品无法通过插件或自定义代码实现类似流程。“未见同类原生数据界面”是**根据所引文档作出的推断，不等于证明其不存在**。竞品能力及套餐随时可能变化；截至 **2026-09-16** 核对了 [Claude Cowork 入门指南](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork)、[Claude 桌面操作](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork)、[Claude 定时任务](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)、[Claude Dispatch](https://support.claude.com/en/articles/13947068-assign-tasks-from-anywhere-in-claude-cowork)、[OpenClaw 能力概览](https://docs.openclaw.ai/tools)、[OpenClaw 渠道](https://docs.openclaw.ai/channels)、[OpenClaw 模型提供商](https://docs.openclaw.ai/concepts/model-providers)、[OpenClaw 自动化](https://docs.openclaw.ai/automation)、[OpenClaw computer use](https://docs.openclaw.ai/nodes/computer-use)及 [OpenClaw 沙盒默认设置](https://docs.openclaw.ai/gateway/sandboxing/modes-scope-and-backend)。九思助理的描述依据当前仓库代码与测试。

## 开始使用

### 安装或从源码运行

当前打包配置面向 **Windows x64**（`.exe`）和 **macOS 13.5 及以上的 Apple Silicon 设备**（`.dmg`、`.zip`）。请从项目发布渠道取得可信安装包。配置中还有 Linux AppImage 构建目标，但这里不承诺已发布 Linux 安装包；内置 Node.js 要求 glibc 2.28 及以上并安装 libatomic。安装包实际内容与签名以发布构建为准。

已有源码检出时，请使用 **Node.js 22.22.1 或更新版本**及 npm（`.nvmrc` 固定了内置 Node.js 版本）：

```bash
npm install
npm run dev
```

`npm install` 会执行原生模块重建及 Node 准备；`npm run dev` 还会构建 WSL/Lima agent 和 MCP bundle。需要准备内置 Python 的文档工作流可用 `npm run dev:with-python`。打包命令为 `npm run build:sophron`、`npm run build:sophron-cn`，或一次构建两个品牌的 `npm run build`；构建会准备更多资源，并要求相应的平台构建环境。`package.json` 中的仓库地址为 SSH 入口，可能需要访问权限。

### 第一次任务

1. 打开应用，选择一个工作区文件夹。
2. 在设置中选择模型通路：填写服务商凭据、连接 Ollama、登录支持的订阅通路，或使用可用的内置账号通路。费用及数据政策请以模型服务商为准。
3. 在聊天中试试：“总结这个文件夹里的 Csv，并生成一份简短报告。”
4. 需要重复处理表格时，打开数据工作台，导入原始表、创建或描述任务、预览各节点，再运行得到结果表。

带截图的完整操作流程见[使用指南](#使用指南)。

## 使用指南

以内置演示数据为例，用截图带你走完主要流程。文中的界面文字均与应用内一致，用「」标出。截图取自干净的演示工作区，API 密钥始终处于掩码状态。

1. [界面总览](#1-界面总览)
2. [配置模型](#2-配置模型)
3. [新建任务并对话](#3-新建任务并对话)
4. [读懂回复：工具调用、产物与上下文面板](#4-读懂回复工具调用产物与上下文面板)
5. [搜索与收起侧边栏](#5-搜索与收起侧边栏)
6. [技能、MCP 连接器与记忆](#6-技能mcp-连接器与记忆)
7. [数据工作台](#7-数据工作台)
8. [云空间](#8-云空间)
9. [自动化](#9-自动化)
10. [把对话转成可复用脚本](#10-把对话转成可复用脚本)
11. [快捷键与使用建议](#11-快捷键与使用建议)

### 1. 界面总览

<p align="center"><img src="docs/images/guide/01-home.png" alt="首页：图标栏、任务侧边栏与输入框" width="100%" /></p>

- **图标栏（最左侧）**：三个页面——任务（对话）、「自动化」（时钟图标）、「数据」（层叠图标）。底部圆形头像打开菜单：「登录」「切换主题」「设置」（`Ctrl+,`）。
- **任务侧边栏**：「新建任务」（`Ctrl+N`）开始一次新对话；任务按「项目」（即工作区文件夹）分组。标题栏中的搜索按钮（`Ctrl+K`）紧邻侧边栏开关。
- **输入框（中央）**：输入需求后点「开始」或按 `Enter`。输入框下方依次是添加附件（`+`）、技能（`@`）、权限模式、工作区/项目选择，以及模型方案（如「默认方案」）。

### 2. 配置模型

点头像菜单 →「设置」（或按 `Ctrl+,`）→「模型配置」。

<p align="center"><img src="docs/images/guide/02-settings-model.png" alt="设置：模型配置" width="100%" /></p>

1. 在「配置方案」中选择已有方案，或点「新建方案」。第一个方案带有「默认」标记。
2. 在「服务与认证」中选择「API 提供商」（DeepSeek、Moonshot、百炼/DashScope、Z.AI、Anthropic、OpenAI、OpenRouter、Ollama 等），填写「API 密钥」。密钥以掩码显示，点右侧眼睛图标可切换可见性。
3. 在「模型与推理」中选择「模型」，也可点「自定义模型」添加；「上下文窗口」和「最大输出」默认「自动检测」；「思考强度」可选「关闭」「低」「中」「高」「极高」「最高」。
4. 点「测试连接」，再点「保存设置」。

其他设置页包括「远程控制」「沙盒」「日志与诊断」「通用」「快捷键」。

### 3. 新建任务并对话

点「新建任务」（`Ctrl+N`）。新任务一定会打开一段空白对话，不会把下一条消息混进旧对话。

<p align="center"><img src="docs/images/guide/05-composer-permission.png" alt="输入框与展开的权限策略菜单" width="100%" /></p>

- **权限模式**（输入框中的盾牌按钮）：
- 「默认权限」：敏感操作与文件改动前询问确认。
- 「自动审查」：自动评估风险，低风险操作直接放行。
- 「完全访问权限」：跳过确认直接执行，请仅在可承受损失的文件夹中使用。
- **工作区**：文件夹按钮（如 `data`）决定 Agent 可读写的工作目录。
- **附件**：点 `+` 给消息添加文件或图片。
- **技能**：输入 `@` 打开技能选择器。

<p align="center"><img src="docs/images/guide/06-mention-skills.png" alt="输入 @ 打开技能选择器" width="100%" /></p>

用 `↑` `↓` 选择、`Enter` 插入、`Esc` 关闭；补全句子后发送即可。例如：“读取结果表 S1_门店经营分析，列出销售额前 3 的门店，用表格展示。”

### 4. 读懂回复：工具调用、产物与上下文面板

<p align="center"><img src="docs/images/guide/07-chat-result.png" alt="已完成的回复，含结果表和右侧上下文面板" width="100%" /></p>

Agent 工作时，你可以看到流式输出以及每一次工具调用。工具调用是可折叠的卡片，展开后能看到请求参数和原始返回。

<p align="center"><img src="docs/images/guide/08-chat-toolcall.png" alt="展开的工具调用卡片，显示请求与返回" width="100%" /></p>

右侧面板（用对话右上角的按钮显示/隐藏）汇总本次任务：

- 当前模型、消息数、工具调用次数，以及输入/输出 token。
- 「上下文用量」：模型上下文窗口已用比例。
- 「产物」：包括「数据对象」（如结果表，可点击打开）和「文件」。
- 「工作目录」，以及关联的数据源和 MCP 连接器。

鼠标移到回复上可使用复制、重新生成等快捷操作。

### 5. 搜索与收起侧边栏

按 `Ctrl+K`（或点标题栏的搜索图标）打开「搜索任务与对话」，可匹配任务标题、项目名和消息内容。`↑` `↓` 选择，`Enter` 打开，`Esc` 关闭。

<p align="center"><img src="docs/images/guide/10-search.png" alt="搜索对话框与匹配结果" width="100%" /></p>

需要更大空间时，点标题栏的侧边栏开关，窗口只保留图标栏和对话区。

<p align="center"><img src="docs/images/guide/11-sidebar-collapsed.png" alt="侧边栏收起后只剩图标栏" width="100%" /></p>

### 6. 技能、MCP 连接器与记忆

**技能**：打开「设置 → 技能」。标签页有「已安装」「内置」「在线市场」。选中技能可查看说明；「在对话中使用」把它插入输入框，「停用」关闭它，「打开目录」查看磁盘上的文件。内置技能有 `docx`、`pdf`、`pptx`、`xlsx`、`skill-creator`。

<p align="center"><img src="docs/images/guide/04-settings-skills.png" alt="设置：技能" width="100%" /></p>

**MCP 连接器**：打开「设置 → MCP 连接器」，点「添加自定义连接器」。

<p align="center"><img src="docs/images/guide/03-settings-mcp-add.png" alt="添加自定义连接器对话框" width="70%" /></p>

填写「名称」，选择「类型」——「HTTP (Streamable)」「SSE (远程)」或「STDIO (本地)」，再填「URL」（或命令）和可选的「请求头」，保持「启用此连接器」开启，点「保存」。若服务端需要授权，应用会跳转到浏览器完成登录。连接成功后，工具会显示在每个任务的上下文面板中。

**记忆**：打开「设置 → 记忆」。顶部开关控制是否启用记忆，「整理」可合并条目；「全部」「核心能力」「项目上下文」三个标签页用于筛选。Agent 提议的条目显示为待确认，点「确认」保留，点垃圾桶图标删除。

<p align="center"><img src="docs/images/guide/23-settings-memory.png" alt="设置：记忆" width="100%" /></p>

### 7. 数据工作台

点图标栏的「数据」。标签页为「数据加工」「原始表」「结果表」「云空间」。通常的工作顺序是：导入原始表 → 在其上构建数据加工 → 查看结果表。

**7.1 导入原始表**：在「原始表」点「新建原始表」。向导分三步：「选择来源」「构建方式」「选择与配置」。来源可以是「Excel / CSV 文件」、「文件夹」或「云盘 / 云表格」。

<p align="center"><img src="docs/images/guide/12-raw-tables.png" alt="原始表列表" width="100%" /></p>
<p align="center"><img src="docs/images/guide/13-raw-import-start.png" alt="新建原始表向导第一步" width="100%" /></p>

选中一行点「预览」，在处理前检查列、类型和数据行。「编辑」调整数据源的读取方式，「移动到分组」把表整理进文件夹。

<p align="center"><img src="docs/images/guide/14-raw-preview.png" alt="原始表预览对话框" width="100%" /></p>

**7.2 构建数据加工**：切换到「数据加工」。列表显示「加工名称」「节点」「最近运行」「自动化」「更新时间」。选中一行后可「运行」「编辑」「移动到分组」或「删除」。

<p align="center"><img src="docs/images/guide/15-pipelines-list.png" alt="数据加工列表" width="100%" /></p>

点「新建数据加工」会打开一块空白画布，并立即在列表中保存一条名为“新的数据加工 1”、标记为「草稿」的记录；不需要时请删除。可以从「使用起始模板」开始，也可以点「AI 生成流程」，用自然语言描述目标。请先在「输入」节点绑定原始表。

<p align="center"><img src="docs/images/guide/16-pipeline-new.png" alt="空白数据加工画布" width="100%" /></p>

在编辑器中，从左侧算子面板（「输入输出」「清洗」「数据变换」「高级计算」）把算子拖到画布并连线；点击节点后在底部面板配置。工具栏有撤销/重做、「AI 生成」、「规整」（整理布局）、「保存」、「试运行」（只预览、不落表）和「保存并运行」。

<p align="center"><img src="docs/images/guide/17-pipeline-editor.png" alt="含多个节点的数据加工编辑器" width="100%" /></p>

**7.3 查看结果表**：运行完成后，输出出现在「结果表」。选中一张表点「预览」查看数据行（分页，每页 100 行）。结果表可以在对话中读取（“读取结果表 …”），也可被自动化使用。

<p align="center"><img src="docs/images/guide/18-result-preview.png" alt="结果表预览" width="100%" /></p>

### 8. 云空间

「云空间」标签页（也可在「设置 → 云空间」中找到）是可选功能，只有在你使用时才会让数据离开本机。它分为两组：「分析空间」（「空间」与「连接」地址）和「云数据源」（「分组」与「服务地址」，通过导入 `config.yaml` 填充）。未配置时徽标显示「未连接」，点击对应行进行设置。

<p align="center"><img src="docs/images/guide/22-cloud-space.png" alt="云空间标签页" width="100%" /></p>

### 9. 自动化

点图标栏的「自动化」。标签页为「自动化」（列表）和「执行日志」。

<p align="center"><img src="docs/images/guide/19-automation-list.png" alt="自动化列表" width="100%" /></p>

列表显示每个自动化的开关、触发方式或计划、动作数量、下次执行和更新时间。点「新建自动化」创建；选中一行后点「立即运行」可手动执行。

自动化编辑页分为两半：

- **左侧：「执行项目」与「触发条件」**。「触发方式」有「手动触发」（仅在点「立即运行」时执行）、「定时触发」和「关联表更新后执行」。定时任务在桌面应用内运行，到点时应用需处于打开状态。
- **右侧：「执行动作」**。点「添加动作」，从四种类型中选择；动作按顺序执行，可设置「上一步成功后执行」，并用「失败时」决定失败后是否停止后续动作：

<p align="center"><img src="docs/images/guide/24-automation-add-action.png" alt="添加动作菜单" width="80%" /></p>

- 「通用任务」：用自然语言给 Agent 下达开放式指令，可选择「模型」。
- 「数据处理」：运行已有数据加工（「处理方式」为「复用数据加工」），选择「执行方式」（如「正式执行」），也可让 AI 创建数据加工。
- 「分析空间同步」：在分析空间与本地数据表之间同步数据。
- 「执行脚本」：运行已保存的脚本，不调用 AI（见[第 10 节](#10-把对话转成可复用脚本)）。

<p align="center"><img src="docs/images/guide/20-automation-config.png" alt="包含数据处理和通用任务的自动化编辑页" width="100%" /></p>

打开「已启用」开关，再点右上角「保存」。「执行日志」记录每次运行（状态、触发方式、开始时间、耗时、产物），展开一次运行可查看每个动作的结果。

<p align="center"><img src="docs/images/guide/21-automation-logs.png" alt="自动化执行日志及展开的一次运行" width="100%" /></p>

### 10. 把对话转成可复用脚本

当一段对话已经通过网络接口取到数据、产出表格并经过验证，可以把这段工作固化成不需要 AI 的脚本。在回复上点「转成脚本」，或在侧边栏该任务的「任务操作」菜单中选择（没有合适的轮次时为灰色）。

<p align="center"><img src="docs/images/guide/09-chat-to-script.png" alt="转成脚本对话框" width="100%" /></p>

在对话框中设置「包名」「运行时」（如 Python 3）「取结果」（取哪一轮、哪个文件）「空数据」（空结果的处理方式），并核对应用提炼出的「要点」。「不带」一栏列出不会被打包的内容：密钥、Cookie、token、环境变量、本机路径和完整数据。「完成后」可选「只生成草稿」或「确认使用后创建自动化」。点「生成脚本」后，脚本会在脚本管理中生成并自测，你确认之前不会被使用。需要登录、Cookie 或密钥的接口暂不支持。之后可通过「执行脚本」动作使用已保存的脚本。

### 11. 快捷键与使用建议

| 操作 | 快捷键 |
| --- | --- |
| 新建任务 | `Ctrl+N` |
| 搜索任务与对话 | `Ctrl+K` |
| 打开设置 | `Ctrl+,` |
| 发送消息 | `Enter` |
| 输入框内换行 | `Ctrl+Enter` |
| 撤销 / 重做（加工画布） | `Ctrl+Z` / `Ctrl+Y` 或 `Ctrl+Shift+Z` |
| 删除选中的节点（加工画布） | `Delete` |
| 关闭弹窗 · 拒绝权限请求 | `Esc` |

macOS 上请把 `Ctrl` 换成 `Cmd`。

使用建议：

- 每个新话题都先点「新建任务」并选对工作区；Agent 只能操作工作区内的文件。
- 正式工作中保持「默认权限」或「自动审查」；只在可丢弃的文件夹里使用「完全访问权限」。
- 设计数据加工时先「试运行」，预览无误后再「保存并运行」。
- 不要把密钥直接贴进对话；请使用掩码的「API 密钥」字段或连接器请求头。详见[数据与安全边界](#数据与安全边界)。
- 不再需要时，可在应用内删除演示用的数据加工、自动化和记忆条目。

## 数据与安全边界

- 工作区文件保存在本机；会话/元信息主要存于 SQLite，表数据存于 DuckDB。**只有在使用选定的外部能力时，数据才会跨出本地边界。**
- 模型提示及相关文件内容可能发送给配置的云端模型或账号支持的模型代理。Ollama 只有在指向真正的本机实例时才可使模型推理留在本地；其他工具或连接器仍可能联网。
- MCP 服务、GUI 自动化、远程渠道、Personal Analysis 云表导入/上传、账号认证、软件更新各有独立的访问或网络边界。只启用需要的能力，并审查凭据与权限。
- Windows 的 WSL2 与 macOS 的 Lima 是**可选的命令执行隔离**，并非应用所有行为都运行在 VM 内。沙盒关闭或不可用时，执行器可能回退到本机。路径限制与权限策略提供额外检查，但不能消除误操作风险。
- 较严格的 `default` 权限档会对写入、编辑和 shell 命令请求确认，但应用初始选择的是 `auto_review`，常见操作可能自动放行；`full_access` 更宽松。请检查当前所选权限档、核查重要改动，并备份不可替代的文件。

## 开发与许可

修改代码时可运行 `npm run typecheck`、`npm run test`、`npm run lint`；模块索引与定向测试见[开发文档](docs/development/README.md)。界面修改须遵循 [UI_STYLE_GUIDE.md](UI_STYLE_GUIDE.md)。

项目采用 [MIT 许可证](LICENSE)。应用源码开放；模型订阅、API 调用及可选云服务可能另行收费。
