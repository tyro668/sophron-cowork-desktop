<p align="center"><img src="resources/logo.png" alt="sophron cowork logo" width="180" /></p>

<h1 align="center">sophron cowork</h1>

<p align="center">A local desktop agent with a built-in data workbench</p>

<p align="center"><a href="./README_zh.md">简体中文</a> · <a href="#what-you-can-do">Capabilities</a> · <a href="#architecture">Architecture</a> · <a href="#comparison">Comparison</a> · <a href="#getting-started">Get started</a> · <a href="#usage-guide">Usage guide</a></p>

sophron cowork (九思助理 in the Chinese build) is an MIT-licensed Electron app for working with files and structured data on your computer. It combines a chat agent with a data workbench: import tables, preview them, build repeatable cleaning workflows, and produce result tables. The same workspace can use Skills, MCP tools, scheduled tasks, memory, and authorized remote messages. Model inference can come from your own API provider, a local Ollama server, a ChatGPT/Codex subscription login, or the app's account-backed model service where available.

The app is local, but **“local app” does not mean “no network traffic.”** Model requests, MCP connectors, remote channels, optional cloud-table transfers, account login, and updates can contact external services. Review the [data and security boundaries](#data-and-security-boundaries) before using sensitive information.

## What you can do

### Work with an agent

- Select a workspace and ask the agent to read, organize, or create files. Attach files and images to a conversation; inspect streamed responses, tool calls, and traces.
- Choose from presets for DeepSeek, Moonshot, Alibaba Cloud/DashScope, Z.AI, Anthropic, OpenAI, OpenAI Codex subscription, OpenRouter, and Ollama. Provider availability, model capabilities, and charges depend on the service you select. The account-backed built-in model is a separate option where enabled.
- Use the bundled `pptx`, `docx`, `pdf`, `xlsx`, and `skill-creator` Skills; add project or global Skills and manage them in the app.
- Connect MCP servers over stdio, SSE, or Streamable HTTP. Presets include Chrome DevTools, Notion, software-development tools, and the bundled GUI-operation server. GUI actions need platform permissions and a suitable vision-capable model; they are not guaranteed to work in every app.

### Prepare structured data

- Import Csv/TSV and Excel files, or a folder of such files, as raw tables. Configure source reading and preview rows and columns before processing.
- Create data pipelines and result tables with a visual workflow canvas or Prep DSL. Operators cover filtering, selecting and mapping fields, deduplication, missing values, conversions, sorting, joins, aggregation, calculated fields, pivot/unpivot, set operations, unnesting, limits, and output sinks.
- Preview individual workflow nodes, run a pipeline, and inspect the result table. GUI workflows, DSL, and generated plans converge on a versioned typed plan with graph and schema validation before saving or running.
- Ask the agent to list, preview, import, and work with data resources through the same command services used by the UI. Requirement analysis can help generate a task for review; generated workflows are validated before execution.
- Optionally connect a Personal Analysis/cloud-table API to browse or import remote tables and upload local tables. This is an explicit external-data path, not part of local-only processing.

### Reuse and trigger work

- Configure recurring or one-time scheduled tasks in the desktop app. They execute through the local session runtime, so the app and computer must be running when a task is due.
- Enable memory to retrieve relevant context before a session and ingest useful context afterward; inspect and manage stored memory in settings.
- With remote control enabled, route authorized messages from Feishu/Lark, DingTalk, WeCom, Slack, or the gateway WebSocket entry point into agent sessions. Channel setup, pairing/authentication, and a running desktop host are required.

## Architecture

<p align="center"><img src="resources/sophron-architecture.png" alt="Raster product architecture and system-interaction diagram: an optional Personal Analysis cloud-table service on the left; the local Electron app, agent runtime, typed data workflow and DuckDB in the center; remote message platforms, model and MCP services, and local data sources on the right; local result tables, agent file deliverables and optional cloud-table writeback below" width="100%" /></p>

The diagram keeps the historical image's cloud ↔ local product ↔ local data-source relationship, but updates the facts to the current code. FineBI Next is a historical deployment scenario, not a hard-coded endpoint in this repository. The implemented cloud connection is a configurable Personal Analysis API: it exports a cloud table as Csv for local import, and can upload a selected local table as Csv using CREATE or REPLACE. Cloud-side charts, dashboards, reports, and publishing belong to the connected external system, not this app's native data workbench.

The React workbench reaches Electron's main process through the preload IPC bridge. `SessionManager` handles session queues, traces and permissions; the agent runtime combines model routing, built-in tools, MCP, Skills, memory and data tools. The UI and agent data tools share `DataCommandService`. Local Csv/TSV or Excel files (including folders of them), and selected cloud tables, enter the raw-table path. GUI workflows, Prep DSL and AI-generated plans converge on a typed plan that is graph- and schema-validated before DuckDB execution. SQLite keeps sessions, traces, schedules and data metadata; DuckDB keeps actual table data. A data pipeline produces a previewable, reusable result table, while the agent can separately create document deliverables with tools and Skills. Model, MCP and remote-message connections are independent optional external boundaries; remote and scheduled tasks still enter the local session runtime.

For implementation details, start with the [developer documentation](docs/development/README.md), the [data-workspace guide](docs/development/data-workspace.md), and the [Prep DSL reference](docs/prep-dsl-reference.md).

## Comparison

The old yes/no table understated other products. All three can use tools and Skills, automate recurring work, and—under the right permissions and platform conditions—operate a browser or desktop. The useful distinction is **how the work is hosted and whether structured data preparation is a native product surface**.

| Dimension                   | sophron cowork                                                                                        | Claude Cowork                                                                                                                                                      | OpenClaw                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Primary surface             | Local Electron chat **and** table/task workbench                                                      | Claude task workspace across web, desktop, and mobile                                                                                                              | Self-hosted agent Gateway, channels, and tools                                                                                    |
| Structured data preparation | Built-in raw/result tables, visual workflow and Prep DSL, typed validation, DuckDB execution          | Works with spreadsheets and produces deliverables through tasks, plugins, and connected tools; official docs do not describe a comparable built-in Prep canvas/DSL | General agent tools/Skills/plugins; its official capability overview does not describe this project's table/task workflow surface |
| Model choice                | Configured API providers, Ollama, Codex subscription login, or account-backed service where available | Claude via a paid Claude plan                                                                                                                                      | Configurable model providers and runtime policies                                                                                 |
| Remote or scheduled entry   | Feishu, DingTalk, WeCom, Slack/WebSocket; **local** scheduled sessions                                | Cross-device sessions/Dispatch and scheduled tasks; cloud tasks can run while a device is off, local access needs Desktop online                                   | Gateway channels plus cron/tasks/heartbeat; can run on a host or eligible nodes                                                   |
| Desktop interaction         | Bundled GUI-operation MCP, subject to OS permissions and model capability                             | Browser and computer use in supported Cowork plans/platforms                                                                                                       | Browser and computer tools on supported, enabled hosts/nodes                                                                      |
| Execution boundary          | Workspace/path checks; optional WSL2 or Lima for command isolation, with native fallback              | Isolated cloud execution; desktop access to explicitly connected local resources                                                                                   | Configurable sandbox and tool policy; sandbox is not enabled by default for ordinary sessions                                     |

This is a comparison of **documented default/product surfaces**, not a claim that competitors cannot reproduce a workflow with custom code or plugins. The observations about what their native data surfaces do not document are **inferences from the cited guides, not proof of absence**. Capabilities and plan availability change; checked on **2026-09-16** against [Claude Cowork's getting-started guide](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork), [Claude computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork), [Claude scheduling](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork), [Claude Dispatch](https://support.claude.com/en/articles/13947068-assign-tasks-from-anywhere-in-claude-cowork), [OpenClaw's capability overview](https://docs.openclaw.ai/tools), [OpenClaw channels](https://docs.openclaw.ai/channels), [OpenClaw model providers](https://docs.openclaw.ai/concepts/model-providers), [OpenClaw automation](https://docs.openclaw.ai/automation), [OpenClaw computer use](https://docs.openclaw.ai/nodes/computer-use), and [OpenClaw sandbox defaults](https://docs.openclaw.ai/gateway/sandboxing/modes-scope-and-backend). This repository's claims are based on its current source and tests.

## Getting started

### Install

The packaging configuration targets **Windows x64** (`.exe`) and **macOS 13.5+ Apple Silicon** (`.dmg` and `.zip`). Obtain a trusted installer from the project's release channel. A Linux AppImage target exists in the build configuration, but this README does not promise a published Linux release; the bundled Node.js requires glibc 2.28+ and libatomic. Installer contents and signing depend on the release build.

To run from a source checkout, use **Node.js 22.22.1 or newer** and npm (`.nvmrc` pins the bundled Node.js version):

```bash
npm install
npm run dev
```

`npm install` runs the project's native-module rebuild and Node preparation. `npm run dev` also prepares the WSL/Lima agents and MCP bundle. For document workflows needing the bundled Python preparation, use `npm run dev:with-python`. Packaging commands are `npm run build:sophron`, `npm run build:sophron-cn`, or `npm run build` for both variants; they download/build additional resources and require platform build prerequisites. The repository URL in `package.json` is an SSH endpoint and may require access.

### First task

1. Open the app and select a workspace folder.
2. In settings, choose a model route: add the provider's credentials, connect Ollama, sign in for a supported subscription route, or use the available built-in account route. Check the provider's own pricing and data policy.
3. Try chat: “Summarize the Csv files in this folder and make a short report.”
4. For repeatable table processing, open the data workbench, import a raw table, build or describe a pipeline, preview its nodes, and run it into a result table.

A step-by-step walkthrough with screenshots is in the [usage guide](#usage-guide).

## Usage guide

A screenshot walkthrough of the main workflows, using the bundled demo data. The app's interface is currently **Chinese-only**, so every label below is quoted exactly as it appears in the app, with an English gloss in parentheses. Screenshots were taken on a clean demo workspace; the API key field is always masked.

1. [Layout at a glance](#1-layout-at-a-glance)
2. [Configure a model](#2-configure-a-model)
3. [Start a task and chat](#3-start-a-task-and-chat)
4. [Read a response: tool calls, artifacts, context panel](#4-read-a-response-tool-calls-artifacts-context-panel)
5. [Search and collapse the sidebar](#5-search-and-collapse-the-sidebar)
6. [Skills, MCP connectors and memory](#6-skills-mcp-connectors-and-memory)
7. [Data workbench](#7-data-workbench)
8. [Cloud space](#8-cloud-space)
9. [Automations](#9-automations)
10. [Turn a chat into a reusable script](#10-turn-a-chat-into-a-reusable-script)
11. [Shortcuts and tips](#11-shortcuts-and-tips)

### 1. Layout at a glance

<p align="center"><img src="docs/images/guide/01-home.png" alt="Home screen: icon rail, task sidebar and composer" width="100%" /></p>

- **Icon rail (far left).** Three labelled pages: **任务** (Tasks, chat), **自动化** (Automations, the clock icon) and **数据** (Data, the stacked-layers icon). The round avatar at the bottom opens a menu with **登录** (Sign in), **切换主题** (Switch theme) and **设置** (Settings, `Ctrl+,`).
- **Task sidebar.** **新建任务** (New task, `Ctrl+N`) starts a conversation. Tasks are grouped under **项目** (Projects), one per workspace folder; tasks without a working directory (for example runs started by automations, titled “[定时任务]”) go under **无工作目录** (No working directory). A search button (`Ctrl+K`) sits in the title bar next to the sidebar toggle.
- **Composer (centre).** Type a request, then press **开始** (Start) or `Enter`. The row under the input holds attach (`+`), skills (`@`), the permission mode, the workspace/project picker and the model scheme (for example **默认方案**, “Default scheme”).

### 2. Configure a model

Open the avatar menu → **设置** (or press `Ctrl+,`) → **模型配置** (Model configuration).

<p align="center"><img src="docs/images/guide/02-settings-model.png" alt="Settings: Model configuration" width="100%" /></p>

1. Under **配置方案** (Schemes) select a scheme, or click **新建方案** (New scheme). The first one is marked **默认** (Default).
2. In **服务与认证** (Service and authentication), pick an **API 提供商** (API provider) such as DeepSeek, Moonshot, DashScope, Z.AI, Anthropic, OpenAI, OpenRouter or Ollama, then paste the **API 密钥** (API key). The key is stored masked; the eye icon toggles visibility.
3. In **模型与推理** (Model and reasoning) choose the **模型** (Model), or add one with **自定义模型** (Custom model). **上下文窗口** (Context window) and **最大输出** (Max output) default to **自动检测** (Auto-detect). **思考强度** (Reasoning effort) ranges from **关闭** (Off) through **低 / 中 / 高 / 极高** to **最高** (Max).
4. Click **测试连接** (Test connection), then **保存设置** (Save settings).

The settings window groups its pages in the left-hand list: **模型与连接** (Models and connections: **模型配置**, **MCP 连接器**, **技能**), **数据与隐私** (Data and privacy: **记忆**, **云空间**), **协作** (Collaboration: **远程控制** Remote control) and **应用** (App: **沙盒** Sandbox, **日志与诊断** Logs and diagnostics, **通用** General, **快捷键** Shortcuts). The footer shows the connection status, for example **连接尚未测试** (Connection not tested yet).

### 3. Start a task and chat

Press **新建任务** (`Ctrl+N`). A new task always opens an empty conversation, so your next message will not be mixed into an old one.

<p align="center"><img src="docs/images/guide/05-composer-permission.png" alt="Composer with the permission mode menu open" width="100%" /></p>

- **Permission mode** (the shield pill in the composer):
- **默认权限** (Default): asks before sensitive operations and file changes.
- **自动审查** (Auto review): evaluates risk and lets low-risk actions run directly.
- **完全访问权限** (Full access): skips confirmations. Use it only in folders you can afford to lose.
- **Workspace.** The folder button (for example `data`) chooses the working directory the agent may read and write.
- **Attachments.** `+` adds files or images to the message.
- **Skills.** Type `@` to open the skill picker.

<p align="center"><img src="docs/images/guide/06-mention-skills.png" alt="Typing @ opens the skills picker" width="100%" /></p>

Pick a skill (`↑` `↓` to move, `Enter` to insert, `Esc` to close), finish the sentence and send. For example: *“Read result table S1_门店经营分析 and list the top 3 stores by sales, as a table.”*

### 4. Read a response: tool calls, artifacts, context panel

<p align="center"><img src="docs/images/guide/07-chat-result.png" alt="A finished answer with a result table and the context panel on the right" width="100%" /></p>

While the agent works you can watch the streamed answer and each tool call. A tool call is a collapsible card; expand it to see the request and the raw response.

<p align="center"><img src="docs/images/guide/08-chat-toolcall.png" alt="An expanded tool call card showing request and response" width="100%" /></p>

The panel on the right (toggle it with the button at the top right of the conversation) summarises the task:

- The active model, message and tool-call counts, and input/output tokens; when the model reports a context window, **上下文用量** (Context usage) is shown too.
- **产物** (Artifacts): **数据对象** (Data objects such as raw tables, pipelines and result tables, which you can click to open; deleted ones are struck through) and **文件** (Files) the task produced.
- **工作目录** (Working directory), which you can copy or open in the file manager, and the linked MCP connectors.

Hover a reply for quick actions such as copy and regenerate.

### 5. Search and collapse the sidebar

Press `Ctrl+K` (or click the search icon in the title bar) to open **搜索任务与对话** (Search tasks and conversations). It matches task titles, project names and message content. `↑` `↓` select, `Enter` opens, `Esc` closes.

<p align="center"><img src="docs/images/guide/10-search.png" alt="Search dialog with results for a keyword" width="100%" /></p>

To get more room, use the sidebar toggle in the title bar. The window then shows only the icon rail and the conversation, and a **新建任务** (New task) icon appears in the title bar so you can still start a conversation at any time.

<p align="center"><img src="docs/images/guide/11-sidebar-collapsed.png" alt="Sidebar collapsed to the icon rail" width="100%" /></p>

### 6. Skills, MCP connectors and memory

**技能 (Skills).** Open **设置 → 技能**. Tabs: **已安装** (Installed), **内置** (Built-in) and **在线市场** (Online marketplace). Filter with the search box, status and sort menus. Select a skill to read its description, supported features and details. **在对话中使用** (Use in chat) inserts it into the composer; **停用** (Disable) turns it off; **打开目录** (Open folder) shows its files on disk. The bundled skills are `docx`, `pdf`, `pptx`, `xlsx` and `skill-creator`.

<p align="center"><img src="docs/images/guide/04-settings-skills.png" alt="Settings: Skills" width="100%" /></p>

**MCP 连接器 (MCP connectors).** Open **设置 → MCP 连接器** and click **添加** (Add) above the list to open **添加自定义连接器** (Add custom connector). Existing connectors show their status in the list, with **编辑** (Edit) and **重新授权** (Re-authorize) actions.

<p align="center"><img src="docs/images/guide/03-settings-mcp-add.png" alt="Add custom connector dialog" width="70%" /></p>

Fill in **名称** (Name), choose a **类型** (Type): **HTTP (Streamable)**, **SSE (远程)** (remote) or **STDIO (本地)** (local), then the **URL** (or command), optional **请求头** (Request headers) and keep **启用此连接器** (Enable this connector) on. Click **保存** (Save). If the server needs authorization, the app sends you to the browser to sign in. Connected tools then show up in the context panel of each task.

**记忆 (Memory).** Open **设置 → 记忆**. The switch at the top enables memory; **整理** (Tidy up) consolidates entries. The tabs **全部** (All), **核心能力** (Core abilities) and **项目上下文** (Project context) and the search box filter the list; the detail view shows **可信等级** (Confidence), **来源** (Source) and **更新时间** (Updated). Entries the agent proposes are marked as pending; use **确认** (Confirm) to keep one or the bin icon to delete it.

<p align="center"><img src="docs/images/guide/23-settings-memory.png" alt="Settings: Memory" width="100%" /></p>

### 7. Data workbench

Click **数据** (Data) in the icon rail. The tabs are, in order, **原始表** (Raw tables), **结果表** (Result tables), **数据加工** (Data pipelines) and **云空间** (Cloud space). The usual order of work is: import raw tables → build a pipeline on them → read the result tables.

**7.1 Import raw tables.** On **原始表**, click **新增原始表** (Add raw table) in the top right; the arrow beside it offers other ways to import. The wizard has three steps: **选择来源** (Choose source), **构建方式** (How to build) and **选择与配置** (Select and configure). A source can be **Excel / CSV 文件** (`.xlsx`, `.xls`, `.csv`), **文件夹** (folder, scanned by file-matching rules) or **云盘 / 云端表** (cloud drive / cloud table, requires sign-in); you can also type a file or folder path, press Enter and click **加载** (Load). The list shows **数据集名称** (Dataset), **来源类型** (Source type: **云端表**, **CSV**, **Excel**), **关联数据加工** (Linked pipelines), **更新时间** (Updated) and **状态** (Status).

<p align="center"><img src="docs/images/guide/12-raw-tables.png" alt="Raw tables list" width="100%" /></p>
<p align="center"><img src="docs/images/guide/13-raw-import-start.png" alt="New raw table wizard, step 1" width="100%" /></p>

Select a row and click **预览** (Preview) to check columns, types and rows before processing. **编辑** (Edit) changes how the source is read; **移动到分组** (Move to group) organises tables into folders.

<p align="center"><img src="docs/images/guide/14-raw-preview.png" alt="Raw table preview dialog" width="100%" /></p>

**7.2 Build a pipeline.** Switch to **数据加工**. The list shows **加工名称** (Name), **节点** (Nodes), **最近运行** (Last run), **自动化** (Linked automations) and **更新时间** (Updated). Select a row and use **运行** (Run), **编辑** (Edit), **移动到分组** or **删除** (Delete).

<p align="center"><img src="docs/images/guide/15-pipelines-list.png" alt="Pipelines list" width="100%" /></p>

Click **新建数据加工** (New pipeline). A blank canvas (**从空白流程开始**, “Start from a blank flow”) opens and a draft named “新的数据加工 1” is saved to the list marked **草稿** (Draft); delete it if you do not need it. Click **使用起始模板** (Use a starter template) to get an Input → Process → Output skeleton, or use **AI 生成** (AI generate) in the toolbar to describe the goal in plain language. Bind the **输入** (Input) node to a raw table first; **返回加工列表** (Back to pipelines) in the top left returns to the list.

<p align="center"><img src="docs/images/guide/16-pipeline-new.png" alt="Blank pipeline canvas" width="100%" /></p>

In the editor, drag operators from the left palette (**输入输出** Input/Output, **清洗** Cleaning, **数据变换** Transform, **高级计算** Advanced) onto the canvas and connect them; click a node to configure it in the bottom panel, which has the tabs **可视化配置** (Visual config), **结构化表达式** (Structured expression), **数据** (Data) and **日志** (Log). Above the canvas are **复制** (Copy), **禁用** (Disable) and **删除** (Delete); the top right has **AI 生成** (AI generate), **保存** (Save), **试运行** (Trial run: preview without writing) and **保存并运行** (Save and run), and the canvas toolbar offers undo/redo, **规整** (Tidy layout), zoom and a minimap.

<p align="center"><img src="docs/images/guide/17-pipeline-editor.png" alt="Pipeline editor with a multi-node flow" width="100%" /></p>

**7.3 Inspect result tables.** After a run the output appears on **结果表**. Select a table and click **预览** to see its rows (paged, 100 per page). Result tables can be read in chat (“read result table …”) and used by automations.

<p align="center"><img src="docs/images/guide/18-result-preview.png" alt="Result table preview" width="100%" /></p>

### 8. Cloud space

Cloud space is optional and sends data off the machine only when you use it. The **云空间** tab on the **数据** page summarises it in two cards: **分析空间** (Analysis space, with its **空间** space count) and **云数据源** (Cloud data sources, with its **分组** group count). The badge shows **未连接** (Not connected) until you configure it; click a row to expand it.

<p align="center"><img src="docs/images/guide/22-cloud-space.png" alt="Cloud space tab" width="100%" /></p>

The connection itself is set up under **设置 → 云空间**: for **分析空间** enter the **服务地址** (Service address) and **API Key**, click **测试连接** (Test connection), then **连接** (Connect); for **云数据源** load the **配置文件** (Config file) with **导入 config.yaml** (Import config.yaml).

<p align="center"><img src="docs/images/guide/25-settings-cloud-space.png" alt="Settings: Cloud space" width="100%" /></p>

### 9. Automations

Click **自动化** (Automations) in the icon rail. Tabs: **自动化** (the list) and **执行日志** (Run logs).

<p align="center"><img src="docs/images/guide/19-automation-list.png" alt="Automation list" width="100%" /></p>

The list shows **自动化名称** (Name), **状态** (Status: the switch and the latest result), **触发 / 说明** (Trigger / description), **动作** (Actions count), **下次执行** (Next run) and **更新时间** (Updated). Use **新建自动化** (New automation) in the top right to create one; select a row to **运行** (Run) it manually, **配置** (Configure) it or **移动到分组** (Move to group).

The editor's top bar has **返回列表** (Back to list), the name, the **已启用** (Enabled) switch, **立即运行** (Run now) and **保存** (Save). Below it the page has two halves:

- **Left: 执行项目** (Project to run in) and **触发条件** (Trigger). **触发方式** (Trigger type) is one of **手动触发** (Manual: only when you click **立即运行**), **定时触发** (Scheduled) or **关联表更新后执行** (Run after a linked table updates). Scheduled tasks run inside the desktop app, so the app must be open when they are due.
- **Right: 执行动作** (Actions). Click **添加动作** (Add action) and choose one of four types, which run in order (each can be set to run only after the previous one succeeds, and to stop later actions on failure via **失败时**):

<p align="center"><img src="docs/images/guide/24-automation-add-action.png" alt="Add action menu" width="80%" /></p>

- **通用任务** (General task): give the agent an open-ended instruction in natural language; choose the **模型** (Model).
- **数据处理** (Data processing): run an existing pipeline (**处理方式** = **复用数据加工**), choose **执行方式** (Mode) such as **正式执行** (Official run), or let AI create a pipeline.
- **分析空间同步** (Analysis-space sync): sync tables between the analysis space and local tables.
- **执行脚本** (Run script): run a saved script without calling the AI (see [section 10](#10-turn-a-chat-into-a-reusable-script)).

<p align="center"><img src="docs/images/guide/20-automation-config.png" alt="Automation editor with a data-processing action and a general task" width="100%" /></p>

Flip the **已启用** (Enabled) switch, then click **保存** (Save) in the top right. **执行日志** records every run (status, trigger, start time, duration, outputs and a result summary). Filter with the search box, the status menu (**全部状态** All, **成功** Succeeded, **失败** Failed, **运行中** Running) and the time range, use **刷新** (Refresh) to reload, and expand a run to see each action's result.

<p align="center"><img src="docs/images/guide/21-automation-logs.png" alt="Automation run logs with an expanded run" width="100%" /></p>

### 10. Turn a chat into a reusable script

When a conversation has fetched data from a web API, produced a table and been verified, you can freeze that work into a script that runs without the AI. Click **转成脚本** (Convert to script) on the reply, or in the task's **任务操作** (Task actions) menu in the sidebar (greyed out until a suitable turn exists).

<p align="center"><img src="docs/images/guide/09-chat-to-script.png" alt="Convert to script dialog" width="100%" /></p>

In the dialog, set **包名** (Package name), **运行时** (Runtime, such as Python 3), **取结果** (Which turn and file to take), **空数据** (Empty-data rule) and review the **要点** (Key points) the app extracted. **不带** (Not included) lists what is never packaged: keys, cookies, tokens, environment variables, local paths and full data. **完成后** (After finishing) is **只生成草稿** (Draft only) or **确认使用后创建自动化** (Create an automation once you confirm). Click **生成脚本** (Generate script); the script is generated and self-tested in the script manager, and nothing is used until you confirm. APIs that need a login, cookie or key are not supported. Use the saved script later with an **执行脚本** action.

### 11. Shortcuts and tips

| Action | Shortcut |
| --- | --- |
| 新建任务 (New task) | `Ctrl+N` |
| 搜索任务与对话 (Search) | `Ctrl+K` |
| 打开设置 (Open settings) | `Ctrl+,` |
| 发送消息 (Send) | `Enter` |
| 输入框内换行 (New line in the composer) | `Ctrl+Enter` |
| 撤销 / 重做 (Undo / redo, pipeline canvas) | `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` |
| 删除选中的节点 (Delete the selected node, pipeline canvas) | `Delete` |
| 关闭弹窗 · 拒绝权限请求 (Close a dialog, deny a permission request) | `Esc` |

On macOS use `Cmd` instead of `Ctrl`.

Tips:

- Start every new topic with **新建任务** and pick the right workspace first; the agent can only touch files inside it.
- Keep **默认权限** or **自动审查** for real work. Switch to **完全访问权限** only for throw-away folders.
- Use **试运行** while designing a pipeline and **保存并运行** only when the preview looks right.
- Never paste secrets into a conversation; use the masked **API 密钥** field or connector headers instead. See [data and security boundaries](#data-and-security-boundaries).
- Delete the demo pipelines, automations and memory entries from the app when you no longer need them.

## Data and security boundaries

- The app stores workspace files locally. Session/metadata storage uses SQLite; table data uses DuckDB. Data remains local **until a selected capability sends it elsewhere**.
- Model prompts and relevant file content can be sent to the configured cloud model or the account-backed model proxy. Ollama can keep inference local only when pointed at a genuinely local instance; other tools or connectors may still use the network.
- MCP servers, GUI automation, remote channels, Personal Analysis/cloud-table import/export, authentication, and software updates each have their own access and network boundary. Enable only what you need and review their credentials and permissions.
- WSL2 on Windows and Lima on macOS are **optional command-execution isolation**, not a blanket VM for every app action. If disabled or unavailable, the sandbox adapter can run natively. File path containment and permission policies provide additional checks, but neither makes destructive actions risk-free.
- The strict `default` permission profile asks before writes, edits, and shell commands, but the app's initial profile is `auto_review`, which can allow these common actions automatically; `full_access` is broader still. Review your selected policy, confirm important changes, and keep backups of irreplaceable files.

## Development and license

Run `npm run typecheck`, `npm run test`, and `npm run lint` when changing code. Module maps and targeted tests are in [docs/development](docs/development/README.md). UI changes must follow [UI_STYLE_GUIDE.md](UI_STYLE_GUIDE.md).

Licensed under [MIT](LICENSE). The application is open source; provider subscriptions, API calls, and optional cloud services may have separate costs.
