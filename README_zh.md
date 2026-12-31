[下载安装包](https://github.com/tyro668/sophron-cowork-desktop/releases/latest) · [English](readme.md) · [能做什么](#能做什么) · [产品架构](#产品架构) · [跟做门店周报](#门店周报) · [运行原理](#运行原理) · [从源码启动](#从源码启动)

# 九思助理

![九思助理：连接云端与本地的桌面工作台](docs/images/guide/zh/workspace.svg)

**九思助理是一款连接云端数据与本地文件的开源桌面 AI 助理。** 比如，销售流水在 FineBI Cloud，退款明细在财务发来的 Excel 里。你可以把两份数据按订单号关联，在桌面上算出各店净销售额，把榜单写回团队网盘，再让 AI 根据核对过的数字起草简报。

## 能做什么

- **从云端取数。** 在「数据 → 云空间 → 分析空间」浏览有权限的项目，预览基础表或分析表，导入为本地原始表。下次更新时，可以让自动化同步同一张表。
- **合并和核对数据。** 导入 Excel、CSV、TSV 或整个文件夹。在可视化画布上关联云端和本地的原始表，去重、计算、分组汇总，逐节点检查行数。也可以用 jflow 脚本保存和复用规则。
- **把结果交给团队。** 定时执行「同步云端表 → 运行数据加工 → 写入网盘 CSV」，再从日志检查每一步。若由云端发起取数请求，可以通过「云数据源」关联指定的本地原始表或结果表。
- **让 AI 处理项目文件。** 在任务里附上文件或图片，让助理整理资料、分析差异、生成文档或演示稿。用技能复用处理步骤，通过 MCP 连接工具，按需启用项目记忆。模型可选本机 Ollama 或配置的模型服务。
- **从聊天工具发起任务。** 配置远程控制并授权后，可以从飞书、钉钉、企业微信等渠道发起桌面会话。远程任务和定时自动化都在本机执行，届时电脑与应用需要保持运行。

## 产品架构

![分析空间的云端表和本地文件进入原始表，桌面加工生成结果表，可写入网盘或导出到本地。云数据源按请求提供已关联的表，AI 助理在项目中处理文件。](docs/images/guide/zh/product-architecture.svg)

**云空间有两种连接方式，区别在于谁发起请求。** 在「设置 → 云空间」分别配置：

- **分析空间：桌面端主动读写。** 使用账号登录，或填写服务地址和 API Key。连接 FineBI Cloud 等兼容服务时，可见的空间、项目和可写文件取决于授权。自动化里的「分析空间同步」有两个方向：「云端表同步到原始表」和「结果表写入网盘文件」。后者写入的是网盘 CSV，**不会修改来源分析表**。
- **云数据源：云端发起请求。** 导入服务方提供的 `config.yaml`，在「数据 → 云空间 → 云数据源」中添加分组、关联要提供的本地表。连接期间，桌面端响应云端的取数请求。只关联允许共享的表，可在「运行日志」中核对请求。

例如，团队只想看到最新榜单，可在首次写入时选「新增并持续替换」。如果选「追加数据行」，每次重跑都会保留之前的行，建议先给结果加上统计周期，并检查是否重复。看板和报表的发布由所连接的云端平台负责。

## 门店周报

下面用一份 CSV 复现门店排名，方便没有云端账号的读者跟做。数据加工和自动化不依赖模型，只有最后写简报时才需要配置模型。

![门店周报的五个加工节点，画布下方显示按净销售额降序排列的八家门店](docs/images/guide/zh/flow.png)

青岚茶铺有八家门店。每周一，运营收到一份流水表，每家店每天一行。扣掉退款，哪家店排第一？如果事后补记一笔 20 元的退款，榜首会不会变？

[获取门店流水 CSV](docs/examples/zh/门店流水.csv) · [查看加工脚本](docs/examples/zh/weekly.jflow) · [对照两次导出结果](docs/examples/zh/)

示例覆盖 2026 年 12 月 7 日至 13 日，店名和数据均为虚构。先把 `门店流水.csv` **复制一份**放进空文件夹，保留原文件以便对照。使用可信的桌面安装包，或[从源码启动](#从源码启动)。如果当前是英文界面，请到「Settings → General → Language」选择「简体中文」。

### 1. 建一个项目，选定工作目录

在「任务」中点击「新建项目」，取名 `青岚茶铺`。点击「添加文件夹」，选择刚才存放副本的目录。项目决定任务在哪个目录里工作，**不会自动把文件导入数据工作区**。

![首次打开任务页，从山水插画下方的新建项目入口开始](docs/images/guide/zh/start.png)

<details>
<summary>查看项目名称和文件夹的填写示例</summary>

![创建青岚茶铺项目，只添加一个本地文件夹](docs/images/guide/zh/project.png)

</details>

### 2. 导入流水，核对字段

打开「数据 → 原始表 → 新增原始表」，选择「Excel / CSV 文件」，打开 `门店流水.csv`。表名保留为 `门店流水`，后面的脚本会按这个名字查找原始表。确认「日期」是日期、「门店」是文本，订单数、营业额和退款额都是整数，再点击「创建原始表」。

![选择与配置：左侧是读取设置，右侧是五个字段的类型和前两条样本](docs/images/guide/zh/schema.png)

<details>
<summary>验收导入结果：56 行、5 列</summary>

选中原始表，右侧会列出来源、规模和字段。「查看数据」打开的是只读预览。如果第一行混入了表头，先回到读取设置检查表头行。

![原始表分组列表与右侧摘要，门店流水共 56 行、5 列](docs/images/guide/zh/tables.png)

</details>

### 3. 把排名规则放到画布上

1. 进入「数据加工 → 新建数据加工」，命名为 `门店周报`。
2. 在空白画布选择「导入 DSL」（也可从右上角「更多」打开），粘贴 [weekly.jflow](docs/examples/zh/weekly.jflow) 的完整内容，点击「应用 DSL」。请确保只有一张名为 `门店流水` 的原始表。
3. 点击「保存并运行」。选中「净额降序」节点，切到下方的「数据」页，就能看到本节开头的榜单预览。

画布上的五个节点依次读取流水、逐行计算 `净销售额 = 营业额 − 退款额`、按门店汇总四个数值字段、按净销售额降序排序，最后写入 `门店净销售榜`。脚本采用**替换写入**，下次直接运行已保存的加工，不必重新导入脚本。

<details>
<summary>查看脚本导入、深色模式下的聚合配置和运行明细</summary>

![导入 DSL 对话框，脚本为每个节点标明了中文名称](docs/images/guide/zh/script.png)

![深色画布中的各店汇总节点，按门店分组，对四个数值字段求和](docs/images/guide/zh/darknode.png)

回到加工列表，右侧「执行明细」可以定位行数变化。「各店汇总」把 56 行流水合并为 8 行，排序前后都应是 8 行。

![加工列表与各节点输入输出行数，整体为 56 行输入、8 行输出](docs/images/guide/zh/pipelines.png)

</details>

### 4. 先核对榜单，再设置自动化

打开「数据 → 结果表 → 门店净销售榜」。在底部「配置」页，可以沿着数据血缘找到原始表 `门店流水` 和加工 `门店周报`。切到「数据」页，核对排名。

![结果表配置中的数据血缘：门店流水、门店周报、门店净销售榜](docs/images/guide/zh/config.png)

江畔店的营业额为 4,350 元，减去 200 元退款，净销售额为 **4,150 元**，只比古城店的 4,140 元多 10 元。博物馆店的营业额最高，但退款达到 780 元，扣除后只排第三。

<details>
<summary>对照第一次导出的八行结果</summary>

![首次运行的只读结果表，江畔店第一、古城店第二](docs/images/guide/zh/output.png)

[第一次导出的 CSV](docs/examples/zh/门店净销售榜.csv) 合计 **1,643 单，净销售额 28,945 元**。如果想保留这一版，请在下一次运行前先导出。

</details>

### 5. 让同一份加工每周一运行

进入「自动化 → 新建自动化」，命名为 `周一更新门店净销售榜`，执行项目选择「青岚茶铺」。

- **触发条件**：选择「定时触发」，周期设为每周一 09:00。
- **添加动作 → 数据处理 → 复用数据加工**：选择「门店周报」。
- **本地文件输入**：选择「运行前刷新，失败时停止」。执行方式选「正式执行」，然后保存。

![左侧配置每周一九点触发，右侧复用门店周报并在运行前刷新本地文件](docs/images/guide/zh/weekly.png)

到点时，电脑和应用需要保持运行，源文件也要能正常读取。示例统计的是**文件里的全部记录**。下一周请在原路径替换成新一周的流水；设置每周运行，不会自动筛选最近七天或替你下载新文件。

### 6. 补一笔退款，验证源文件确实重新读取了

打开工作目录中的 CSV，找到第一条数据 `2026-12-07,江畔店,27,520,0`，只把最后的退款额从 `0` 改为 `20`，保存到原路径。回到自动化，点击「立即运行」，再到「日志 → 查看产物」打开结果表。如果预览已打开，点击刷新。

![执行日志显示手动触发成功，产出一张结果表，未执行外部交付](docs/images/guide/zh/logs.png)

**古城店以 4,140 元升至第一，江畔店降至 4,130 元。** 榜单仍然只有 8 行，不是 16 行。如果日志显示成功但数字没变，请检查修改的是不是原路径下的文件，以及是否启用了运行前刷新。

![更正后的结果表，古城店第一，江畔店退款额增至 220 元](docs/images/guide/zh/corrected.png)

<details>
<summary>导出更正后的结果</summary>

在结果表右上角选择「更多 → 导出 → CSV 文件」或「Excel 文件（2013）」。对照[更正后的 CSV](docs/examples/zh/更正后.csv)，退款合计 1,785 元，净销售额合计 28,925 元。自动化更新的是结果表，导出文件是单独一步。

![结果表的导出菜单提供 CSV 和 Excel 两种格式](docs/images/guide/zh/export.png)

</details>

这里演示的是**保存周计划后手动触发一次**，不是等待定时器到点执行。体验结束后，可以在自动化列表里停用这条计划。

### 7. 让助理起草一句店长简报（可选）

在「设置 → 模型配置」中选择服务商或本地模型，测试连接并保存。回到「青岚茶铺」项目新建任务，只把核对过的数字交给助理：

> 门店周报：补记退款后，古城店净销售额 4,140 元，江畔店 4,130 元，差额 10 元。请补全给店长的简报：「古城店净销售额…元，江畔店…元，两店相差…元。」无需调用工具。

![本地 Qwen 模型根据核对过的数字起草简报，左侧是项目任务，右侧是模型用量与工作目录](docs/images/guide/zh/brief.png)

模型只负责措辞，没有重新计算榜单，也没有发送消息。发布前再对照一次结果表。左侧任务列表和右侧上下文面板可以分别收起，方便阅读长对话。

<details>
<summary>调整语言、外观和工具</summary>

「设置 → 通用」支持切换语言、浅色／深色／跟随系统主题和五种色系。本文使用 Linux Electron 实机截图，界面语言为简体中文，色系为薄荷绿。macOS 的窗口按钮和标题栏布局有所不同。

![通用设置中的主题、应用标识、五种色系与简体中文选项](docs/images/guide/zh/appearance.png)

</details>

## 运行原理

![桌面应用架构：任务走助理会话，自动化与画布复用本地加工，SQLite 存元数据，DuckDB 处理表数据](docs/images/guide/zh/architecture.svg)

- React 工作台通过 [Electron 预加载桥接层](src/preload/index.ts) 调用主进程。[会话管理器](src/main/session/session-manager.ts) 协调对话和工具权限。
- 可视化画布与 [jflow](src/shared/jflow/) 都可以描述加工逻辑。[数据命令](src/main/data/data-command-service.ts)和[自动化动作](src/main/automation/default-actions.ts)都能执行已保存的加工。[DuckDB](src/main/data/store/data-store-context.ts) 处理本地表和查询，SQLite 保存元数据与应用记录。
- [分析空间同步动作](src/main/automation/cloud-sync-action.ts)调用[分析空间服务](src/main/data/analysis-space-command-service.ts)下载云表快照或写入网盘 CSV。[云数据源](src/main/core/cloud-datasource/referenced-source.ts)则通过表引用读取本地数据，无需先导出网盘文件。
- **本地运行不等于完全离线。** 模型请求可能包含提示词、文件内容或工具结果。登录、更新、云端传输、远程消息与 MCP 工具也可能联网。请缩小工作目录范围，核对工具权限，写入前备份重要文件。可选的 WSL2 或 Lima 隔离只作用于支持的命令，并不覆盖整个应用。

## 从源码启动

准备 Node.js **22.22.1 或更高版本**（见 [.nvmrc](.nvmrc)）、npm 和当前平台的原生模块编译工具。在仓库根目录执行：

```sh
npm install
npm run dev
```

安装阶段会准备 Electron 并重建原生模块。开发启动时还会准备 Node 运行时、代理程序和 MCP 工具。需要打包的 Python 环境来处理文档时，使用 `npm run dev:with-python`。

### 不启动桌面也能运行

**Sophorn Core** 提供会话、数据加工和自动化等业务能力。**Sophorn Desktop** 仍在 Electron 主进程中使用 Core，负责窗口、托盘及系统交互；**Sophorn CLI** 启动独立的 Node.js 引擎。两者共享代码，但 CLI 使用独立数据目录，不会自动读取现有桌面库。

完成依赖安装后，运行 `npm run build:cli`，再执行 `node dist-sophorn/cli.mjs --help`。参见[命令行示例、进程协议和开发边界](docs/development/sophorn.md)。

### 连接分析空间（可选）

九思按接口协议登录和同步，不限制服务提供方。启动前设置 `SOPHRON_ANALYSIS_ORIGIN=https://data.example.com`，将示例换成服务的 HTTPS 根地址，不带 API 路径。本机调试也可以用 `http://127.0.0.1:端口`。完全退出并重新启动九思，在左侧个人菜单核对地址并登录，再打开「数据 → 云空间 → 分析空间」。已连接的独立 API Key 优先于账号，使用账号同步前请先断开该连接。

不同服务的会话互不通用。移除该环境变量后重启，即可切回内置账号。分析空间账号只授权数据访问，无需服务提供 AI 模型或积分；模型在「设置 → 模型配置」单独配置。

#### 服务端接入：登录和结果表同步

以下路径均相对于上述根地址。除浏览器授权跳转外，接口使用 JSON，成功响应为 `{"success":true,"data":…}`。`clientId` 固定为 `sophorn-desktop`，`scope` 为 `profile read write`。

1. **授权**：浏览器打开 `GET /api/desktop/auth/authorize`，携带 `clientId`、`scope`、`state`、`redirectUri`、`codeChallenge` 和 `codeChallengeMethod=S256`。授权后回跳到 `http://127.0.0.1:<动态端口>/callback`，返回一次性 `code` 和原始 `state`。
2. **换令牌**：`POST /api/desktop/auth/token` 接收 `grantType=authorization_code`、`clientId`、`code`、`redirectUri`、`codeVerifier`。服务端校验 PKCE 后在 `data` 中返回 `accessToken`、`user.userId`，可附 `expiresIn`（秒）和 `refreshToken`。刷新时同一路径接收 `grantType=refresh_token`、`clientId`、`refreshToken`。
3. **核验身份**：`GET /api/desktop/auth/me` 返回与令牌一致的 `user.userId` 和上述 `scope`，如返回 `clientId` 也须一致。此接口、后续数据请求和 `POST /api/desktop/auth/logout` 均使用 `Authorization: Bearer <accessToken>`。
4. **同步**：数据接口前缀为 `/api/personal/analysis/v1`。`GET /spaces` 列出空间，`GET /spaces/{spaceId}/projects` 列出项目。`POST /spaces/{spaceId}/projects/{projectId}/drive/files/sync` 接收 `outputId`、`csvContent`、`expectedVersion`，新建时传 `fileName` 和版本 `0`，更新时传 `fileId` 和当前版本。返回 `fileId`、`fileName`、`version`。服务端应按 `outputId` 防止重复创建，并拒绝版本冲突的写入。

更新前，客户端通过 `GET /spaces/{spaceId}/projects/{projectId}/drive/files/{fileId}` 核对文件类型、写权限和版本。请返回 `fileType: "csv"`、`writable: true` 和整数 `version`。追加时还需通过同一路径下的 `GET …/download` 返回 `downloadUrl`，供客户端下载原文件并合并。

更多数据接口及字段见[分析空间客户端](src/main/data/personal-analysis-client.ts)；[接入测试](tests/analysis-desktop-auth.test.ts)展示了两个独立服务的登录和同步流程。

## 安装与发布

首次安装或使用 v10.1.0 等没有在线更新入口的旧版时，请从页首「下载安装包」手动安装一次带更新功能的正式版。手动下载时，可用同一版本的 `SHA256SUMS.txt` 核对 SHA-256。

支持在线更新的官方安装版会在启动后及每 6 小时检查 GitHub Releases。仅当有匹配本机的更新正式版时，左栏「设置」上方才显示「更新」。

- **已安装 v10.1.1**：点击「下载更新」后在后台下载并校验。保存工作后，再打开安装包完成升级：Windows 使用安装向导，macOS 退出应用后拖入「应用程序」替换，Linux DEB 使用系统安装器，AppImage 可选择「安装并重启」。
- **一键更新（v10.1.1 之后的开发版）**：先保存工作，再点一次「更新」。应用会后台下载、校验并尝试自动安装、重启。检测到未保存的编辑或任务仍在执行时，安装会暂停；处理完后再点一次即可复用已校验的安装包。系统授权仍需本人确认。应用目录不可写或自动安装失败时，可改用已下载的安装包手动升级。

- **macOS 13.5+**：Apple 芯片选 `mac-arm64.dmg`，Intel 选 `mac-x64.dmg`。打开磁盘映像，将九思助理拖入「应用程序」。应用使用临时签名，未经 Apple 公证，系统可能阻止首次打开。
- **Windows x64**：运行 `win-x64.exe`，按安装向导操作。安装程序未签名，Windows 可能提示发布者未知。
- **Linux x64**：Debian / Ubuntu 使用 `sudo apt install ./文件名.deb`。也可以给 `.AppImage` 文件添加执行权限后运行。AppImage 通常需要 FUSE 2；内置 Node 需要 glibc 2.28+ 和 libatomic。

**维护者**：先在 Actions → Desktop installers → Run workflow 试构建，不发布。正式发布前提交 `package.json` 和 `package-lock.json` 的新版本号，将对应的 `vX.Y.Z` 标签推送到 GitHub。只有四个原生构建任务都通过打包和 GUI 启动检查，[工作流](.github/workflows/desktop.yml)才会把五个安装文件和校验清单写入同一条 Release。不要移动已发布的标签。

修改界面前请阅读[工作台设计说明](design.md)和 [UI 规范](UI_STYLE_GUIDE.md)。

项目采用 [MIT 许可证](LICENSE)。模型和外部服务可能另行收费。
