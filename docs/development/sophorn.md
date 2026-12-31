# Sophorn Core / Desktop / CLI

**Core 是业务实现，Desktop 和 CLI 是两个入口。** 它们共享代码，不共享一个正在写入的工作库。桌面版仍在 Electron 主进程组装 Core，关窗、退出、自动更新的用户操作方式不变。独立引擎只在显式启动时运行，没有额外的开机服务、监听端口或对现有桌面数据的迁移。

```text
React → preload → Electron IPC → Desktop 适配器 ─┐
                                                 ├→ Core 命令 / 领域服务 → SQLite / DuckDB
CLI → Node 子进程 → 请求校验 → Headless 适配器 ──┘
           ↑                      ↑
      专用 IPC 响应           独立调用可用 stdin/stdout
```

## 开发与验证

使用仓库指定的 Node（见 `.nvmrc`）。在**独立的源码副本**可只装开发和运行依赖，跳过桌面端 postinstall，不下载或运行 Electron 二进制。需要系统平台匹配的 SQLite、DuckDB、esbuild 等原生包，不要从其他平台复制 `node_modules`。若已有完整桌面开发环境，无须重新安装。

```sh
npm ci --ignore-scripts
npm run test:core
node dist-sophorn/cli.mjs --help
```

`test:core` 包括独立类型检查、构建与进程级回归。`build:core` 仅生成引擎，`build:cli` 生成引擎和 CLI。两者都生成两个 worker 和独立 Node 依赖清单，不把桌面运行时装入引擎；输出目录是 `dist-sophorn/`。构建产物依赖外部 npm 模块，不能只复制一个 `.mjs`。无需构建渲染层。当前没有单独发布 CLI 安装包。切换回桌面开发时按仓库根目录说明正常安装。

### 在独立本地目录练习

以下示例供 POSIX shell 使用。PowerShell 可用 `$env:SOPHORN_HOME` 指定空目录。默认位置为 `~/.sophorn`。这是应用私有数据目录，不是项目工作区。不要指向桌面数据、同步盘、网络共享或其他应用的目录。不要移动或删除锁文件。桌面库和独立 Core 目录按标记相互隔离，不能混用。

```sh
sample=$(mktemp -d)
export SOPHORN_HOME="$sample/profile"
mkdir "$sample/work"
cli() { node dist-sophorn/cli.mjs "$@"; }
cli project create "$sample/work" demo
printf 'item,amount\na,17\nb,25\n' > "$sample/work/prices.csv"
cli data import "$sample/work/prices.csv" prices
cli data sources
```

把**导入结果**的 `id` 作为表 ID（不是 `sourceId`），再把创建任务结果的 `id` 作为任务 ID：

```sh
cli data preview TABLE_ID 20 0
cli automation create-preview TABLE_ID check 20
cli automation run TASK_ID
cli automation runs TASK_ID
```

- `session create PROJECT_ID 'title'` 创建草稿，`session search 'title'` 检索会话。`ai ask 'prompt'` 是独立的一次性请求，不替代桌面的工具执行或多轮对话。只从环境读取 `SOPHORN_AI_BASE_URL`（OpenAI 兼容的 HTTPS 或本机回环 HTTP 地址）、`SOPHORN_AI_MODEL`、`SOPHORN_AI_KEY`。请使用本机的安全凭据注入方式。命令行参数可能被进程列表与 shell 历史记录保存，不要传入秘密。设置 `SOPHORN_DEBUG=1` 可查看子进程诊断，排查完取消设置。
- `data flow FILE.jflow 20` 读取本地可信 jflow，临时运行并返回预览；使用当前 Core 库中的表引用，不持久化加工结果。未开放任意脚本、远控、云端登录、MCP 授权或桌面弹窗。不要运行来源不明的文件。
- `automation schedule-preview TABLE_ID check 60` 创建 60 秒后执行一次的本地预览任务。随后运行 `automation watch` **保持进程在前台**，接收启动响应和 `automation.completed` 通知；Ctrl-C 停止。普通命令不启动调度，监听期间不能用另一个进程打开同一个库。退出后可读 `automation runs TASK_ID`。不会在后台自动拉起新引擎。
- 普通 CLI 命令的标准输出为 JSON，帮助和版本号除外。参数错误返回 2、服务失败返回 1。数据预览使用 `limit`（1–200）和 `offset` 分页，不以 JSON 传递整张表。

### 其他本地客户端

只信任当前用户启动的本地子进程。不要将该接口桥接至网络或为不可信网页、插件开放。仅支持 [契约](../../src/shared/contracts/sophorn.ts) 中列出的 JSON-RPC 2.0 子集：每行一个带 `id`、`method` 和 `params` 的对象，非批量，顺序执行。独立调用时读取 stdout，对 stderr 单独处理；CLI 使用专用 Node IPC 返回通道。`events.subscribe` 只订阅完成事件，不启动定时器。`automation.watch` 则两者都做。连接中断后以持久化运行记录为准，不自动重放命令。

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"project.list","params":{}}' | node dist-sophorn/engine.mjs
```

嵌入 Node 时，先设好环境，再导入 `dist-sophorn/core.mjs` 的 `openCore(notify?)`，用 `execute(request)` 提交上述对象，并在 `finally` 中 `await core.close()`。每个进程只允许一个内核生命周期。若需切换库或重新打开，请启动新进程。独立引擎 EOF 正常收尾；中断时先停止接收新任务，取消活动模型调用，再等待已接纳的任务收尾。独立进程有 35 秒退出兜底，异常退出后锁由操作系统释放，不代表外部操作已回滚，重试前请先查运行记录。

## 维护边界

1. 新增业务放在领域模块；共享入口在 [Core 命令](../../src/main/core/commands.ts) 和 [事件](../../src/main/core/outputs.ts)。不得从 Core 引入窗口、IPC、更新、渲染层或 CLI 代码。宿主能力通过 [CoreHost](../../src/main/core/ports.ts) 注入，由 `#sophorn-host` 分别绑定到 Desktop 或 Headless。独立构建检查实际依赖图。
2. [Desktop](../../src/main/desktop/) 保留鉴权、权限交互、系统弹窗、UI 通知和既有 IPC 兼容。不要把 Electron IPC 全量透传到无界面端。新命令须在 [Headless](../../src/main/headless/) 显式开放、校验并裁剪响应；[CLI](../../src/main/cli/) 只解析参数与处理传输，不导入存储或服务。
3. 新增 worker 必须分别检查 Node 和桌面打包入口。改动后执行 `npm run test:core`、`npx tsc -b` 以及 [桌面回归](../../.github/workflows/regression.yml)。涉及密钥、文件授权、安装或退出时，另在目标系统的安装版验证。
