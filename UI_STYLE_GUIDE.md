# 九思助理 UI 风格规范

> **青绿山水工作台**：四个工作区的布局、画布和页签以[当前设计说明](design.md)与[中文版实机流程](README_zh.md)为准。下文是基础控件规范；涉及主按钮颜色、导航渐变、首页插画和平台字号时，以当前主题变量、[工作台样式](src/renderer/styles/jade.css)和 [macOS 字号](src/renderer/styles/mac-typography.css)为准，不要把示例颜色固定到组件上。

本项目面向长时间使用的桌面工作台，统一采用**高对比度中性灰 + 圆角卡片风格**的现代桌面视觉体系：以清爽的中性灰画布托举纯白卡片、面板、弹窗与浮层，用清晰的 `1px` 边框、克制的柔和阴影、圆角胶囊控件与明确的高对比度文字层级替代沉闷发灰的旧式贴边网格。所有新增页面、组件开发与界面改造均须遵循本规范。

---

## 1. 设计原则

- **清晰图底与高对比度**：浅色模式以中性灰画布（`#F4F5F7`）与纯白抬升表面（`#FFFFFF`）建立明确的层次，深色模式以冷深灰画布（`#0D0F13` / `#12151B`）与抬升表面（`#1B1F28`）拉开层次；文字保持高对比度（主字炭黑、次字中性深灰、弱字清晰可读），彻底杜绝「发灰、发糊、灰底浅灰字」的观感。
- **圆润克制形态**：弹窗统一 `20px` 大圆角，按钮与页签统一胶囊形（`rounded-full`），主 CTA 使用炭黑实底（深色模式自动反转），卡片、输入框、下拉菜单与工具栏控件使用协调圆角 + `1px` 细边框 + 轻阴影；避免尖锐直角切分与过度拥挤的表格线。
- **零重特效与快响应**：禁止毛玻璃（`backdrop-filter` 在全局已被强制关闭）、渐变背景、发光、霓虹描边、大面积半透明叠层与背景纹理；全局过渡与动画收紧至 `120ms`，并遵循 `prefers-reduced-motion`（Radix 弹层禁用动画以避免闪烁）。
- **去噪与去解释化配置**：配置界面只展示**配置项、当前值和必要状态**，不在配置项下方增加大段解释性小字；配置卡片内不画逐行横分隔线，工具栏不画贴边竖线切分单元，选中行不画左侧强调竖条。
- **结构稳定优先**：未明确要求布局改版时，保持既有页面分栏、信息顺序与交互路径不变。

---

## 2. 主题体系、高对比度色板与语义 Token

所有颜色、表面、边框与阴影均定义在 `src/renderer/styles/globals.css` 并通过 `tailwind.config.js` 映射为语义类（支持 Tailwind 透明度修饰符，如 `bg-accent/15`）。**严禁在组件中硬编码色值或为单一主题编写条件样式。**

### 2.1 明暗模式与五套强调色系（运行时切换）

- **明暗切换**：`:root` 默认定义深色变量，`:root.light` 定义浅色变量（限定在 `:root` 上，避免 React Flow 等子树的 `.light` 类污染变量）。用户可在「设置 → 通用 → 外观」选择 `light` / `dark` / `system`（新用户默认 `light`）。
- **中性铬件不变色，仅切换强调色系**：应用主画布、纯白卡片、边框、文字与阴影在浅/深模式下始终保持纯净的高对比度中性灰阶，**不随强调色相整体染色**，确保换色后界面依旧干净锐利、不发脏发灰。
- **五套强调色系运行时切换**：通过 `document.documentElement` 上的 `data-accent-theme` 属性实时切换，持久化于 `AppConfig.accentTheme`。**新安装默认值为 `mint`（薄荷绿）**（同时定义在 `src/main/config/config-store.ts` 与 `src/renderer/store/slices/config-slice.ts`）；选中 `mint` 时移除 `data-accent-theme` 属性并回退样式表默认基准，选中 `lake` / `lavender` / `orange` / `rose` 时设置对应属性，分别由 `:root.light[data-accent-theme='...']` 与 `:root:not(.light)[data-accent-theme='...']` 生效：

| 色系标识              | 名称     | 主色 `--color-accent` | 悬停 `--color-accent-hover` | 前景 `--color-accent-foreground` | 浅色文字 / 浅底（`text` / `muted`） | 深色文字 / 浅底（`text` / `muted`） |
| --------------------- | -------- | --------------------- | --------------------------- | -------------------------------- | ----------------------------------- | ----------------------------------- |
| `mint`（默认/无属性） | 薄荷绿   | `#198758`             | `#147049`                   | `#FFFFFF`                        | `#15734B` / `#E6F6EE`               | `#7CE0B0` / `#17382A`               |
| `lake`                | 湖蓝     | `#1978A8`             | `#13648D`                   | `#FFFFFF`                        | `#166894` / `#E6F4FB`               | `#7DD3FC` / `#163344`               |
| `lavender`            | 薰衣草紫 | `#6C4CE0`             | `#5A3CC7`                   | `#FFFFFF`                        | `#5B3CC4` / `#EFEBFF`               | `#C4B5FD` / `#2E2552`               |
| `orange`              | 暖橙     | `#BA5810`             | `#9E490C`                   | `#FFFFFF`                        | `#A34B0D` / `#FFF0E5`               | `#FDBA74` / `#422A18`               |
| `rose`                | 玫红     | `#C73866`             | `#AB2C55`                   | `#FFFFFF`                        | `#AE2D57` / `#FCEBF1`               | `#F9A8C4` / `#452030`               |

- **品牌标识与连接器**：`BrandMark`（支持 `mark` / `fold` 变体）跟随 `--color-brand-mark`；MCP 状态徽章跟随 `--color-mcp`（随色系切换）。新增色系必须同时在 `:root.light` 与 `:root:not(.light)` 下提供完整变量及对应 `-rgb` 分量。

### 2.2 核心语义 Token 对照表

下表列出高对比度中性灰体系与 `mint` 基准强调色在浅色 / 深色模式下的实际 Token 值：

| 语义用途                       | CSS 变量                                          | Tailwind 类                                         | 浅色值（`:root.light`）           | 深色值（`:root`）                 |
| ------------------------------ | ------------------------------------------------- | --------------------------------------------------- | --------------------------------- | --------------------------------- |
| 应用画布底色                   | `--app-backdrop`                                  | —                                                   | `#F4F5F7`                         | `#0D0F13`                         |
| 主工作区背景                   | `--color-background`                              | `bg-background`                                     | `#FFFFFF`                         | `#12151B`                         |
| 次级画布背景（侧栏/配置底）    | `--color-background-secondary`                    | `bg-background-secondary`                           | `#F4F5F7`                         | `#0F1116`                         |
| 抬升表面（卡片/弹窗/菜单）     | `--color-surface`                                 | `bg-surface`                                        | `#FFFFFF`                         | `#1B1F28`                         |
| 弱化表面（表头/分组底/页签槽） | `--color-surface-muted`                           | `bg-surface-muted`                                  | `#F4F5F7`                         | `#161A22`                         |
| 悬停表面                       | `--color-surface-hover`                           | `bg-surface-hover`                                  | `#EBEEF3`                         | `#262C38`                         |
| 激活 / 展开表面                | `--color-surface-active`                          | `bg-surface-active`                                 | `#E1E5ED`                         | `#313847`                         |
| 常规 / 强调边框                | `--color-border`                                  | `border-border`                                     | `#D5D9E2`                         | `#384052`                         |
| 卡片 / 控件边框                | `--color-border-muted`                            | `border-border-muted`                               | `#E2E5EC`                         | `#2C3342`                         |
| 细分隔线                       | `--color-border-subtle`                           | `border-border-subtle`                              | `#ECEEF2`                         | `#232835`                         |
| 主要文字（炭黑 / 亮白）        | `--color-text-primary`                            | `text-text-primary`                                 | `#111318`                         | `#F3F5F8`                         |
| 次要文字（neutral-600+）       | `--color-text-secondary`                          | `text-text-secondary`                               | `#4B5059`                         | `#B4BCC9`                         |
| 弱文字 / 占位符                | `--color-text-muted`                              | `text-text-muted`                                   | `#6A707C`                         | `#848D9E`                         |
| 主 CTA 实底（炭黑 / 反转白）   | `--color-cta`                                     | `bg-cta`                                            | `#181B20`                         | `#F3F5F8`                         |
| 主 CTA 悬停                    | `--color-cta-hover`                               | `bg-cta-hover`                                      | `#2C313A`                         | `#DDE2EA`                         |
| 主 CTA 前景                    | `--color-cta-foreground`                          | `text-cta-foreground`                               | `#FFFFFF`                         | `#111318`                         |
| 深色胶囊 Tooltip 背景 / 文字   | `--color-tooltip-bg` / `tooltip-text`             | `bg-tooltip` / `text-tooltip-foreground`            | `#181B20` / `#FFFFFF`             | `#262C38` / `#F3F5F8`             |
| 强调主色 / 悬停                | `--color-accent` / `accent-hover`                 | `bg-accent` / `bg-accent-hover`                     | `#198758` / `#147049`             | `#198758` / `#147049`             |
| 强调浅底                       | `--color-accent-muted`                            | `bg-accent-muted`                                   | `#E6F6EE`                         | `#17382A`                         |
| 强调文字 / 悬停 / 柔文字       | `--color-accent-text` / `hover` / `muted`         | `text-accent` / `text-accent-text`                  | `#15734B` / `#0F5C3B` / `#1A7A51` | `#7CE0B0` / `#A7F0CD` / `#92E8BF` |
| 强调实底前景                   | `--color-accent-foreground`                       | `text-accent-foreground`                            | `#FFFFFF`                         | `#FFFFFF`                         |
| 成功 / 警告 / 错误             | `--color-success` / `warning` / `error`           | `text-success` / `warning` / `error`                | `#168053` / `#B4690E` / `#D1344B` | `#34C77B` / `#E5A93C` / `#F06472` |
| 成功 / 错误实底前景            | `--color-success-foreground` / `error-foreground` | `text-success-foreground` / `text-error-foreground` | `#FFFFFF` / `#FFFFFF`             | `#09130D` / `#17090B`             |

> 阴影 Token：`--shadow-soft`（控件与卡片轻托举）、`--shadow-card`（独立卡片与输入壳）、`--shadow-elevated`（弹窗、下拉浮层、Tooltip），均通过 `shadow-soft` / `shadow-card` / `shadow-elevated` 消费。  
> 专项领域 Token 同样定义在 `globals.css`：`--data-grid-*`（数据表）、`--workflow-*`（画布点阵/连线/小地图）、`--code-preview-*` / `--code-token-*` / `--color-syntax-*`（代码预览与表达式高亮）。

### 2.3 对比度与交互状态强制规则

- **画布与抬升面分离**：浅色模式下，独立卡片、配置面板、模态弹窗与下拉菜单必须使用纯白 `bg-surface`（`#FFFFFF`），配合清晰 `1px` 边框（`border-border` / `border-border-muted`）与轻阴影（`shadow-soft` / `shadow-card` / `shadow-elevated`），落在中性灰画布（`bg-background-secondary` `#F4F5F7`）之上；深色模式下由 `#1B1F28` 卡片与 `#2C3342`/`#384052` 边框在 `#0D0F13`/`#12151B` 画布上清晰浮起。
- **高对比度文字层级，严禁「灰底浅灰字」**：
  - 标题与正文主值统一使用炭黑 `text-text-primary`（浅色 `#111318`，白底对比度 >18:1；深色 `#F3F5F8`）。
  - 字段标签、次级文案、未激活按钮/页签文字统一使用 `text-text-secondary`（浅色 `#4B5059`，相当于 neutral-600+，在 `#FFFFFF` 上对比度约 7.9:1、在 `#F4F5F7` 上约 7.2:1；深色 `#B4BCC9`）。
  - 占位符、时间戳与弱状态信息使用 `text-text-muted`（浅色 `#6A707C`，白底对比度 ≥4.9:1；深色 `#848D9E`）。
  - **严禁在 `bg-surface-muted` / `bg-background-secondary` / `bg-surface-hover` 等灰色填充上使用浅灰或降透明度的低对比度文字**（如 `text-text-muted/60`）；灰底上的标签与常规内容必须使用 `text-text-secondary` 或 `text-text-primary`。
- **实心按钮前景严禁硬编码 `text-white`**：使用 `bg-cta`、`bg-accent`、`bg-error`、`bg-success` 时，必须成对使用 `text-cta-foreground`、`text-accent-foreground`、`text-error-foreground`、`text-success-foreground`，保证明暗模式与五套色系下均 ≥4.5:1。
- **强调文字统一使用 `text-accent`**：Tailwind 的 `text-accent` 已映射为 `--color-accent-text`，在浅色与深色背景下均经过可读性校准。
- **明暗模式交互状态统一标准**：

| 状态          | 浅色表现                                                      | 深色表现                                                      | 约束要点                                                        |
| ------------- | ------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------- |
| Hover（悬停） | `bg-surface-hover`（`#EBEEF3`），文字升为 `text-text-primary` | `bg-surface-hover`（`#262C38`），文字升为 `text-text-primary` | 悬停底色必须肉眼清晰可辨，不可近乎透明                          |
| Active / Open | `bg-surface-active`（`#E1E5ED`）                              | `bg-surface-active`（`#313847`）                              | 下拉触发器 `data-[state=open]` 与按压态使用此层级               |
| Selected      | `bg-accent-muted` + `text-accent` + `font-medium`             | `bg-accent-muted` + `text-accent` + `font-medium`             | 圆角填充高亮（`rounded-xl` / `rounded-full`），**禁用左侧竖条** |
| Focus-visible | `ring-2 ring-accent/25`～`ring-accent/40` + `border-accent`   | 同左                                                          | 键盘聚焦轮廓清晰可见                                            |
| Disabled      | `disabled:pointer-events-none disabled:opacity-45`（或 `50`） | 同左                                                          | 禁用态保留边框与标签轮廓，不可与背景融为一体                    |

---

## 3. 容器、阴影与配置表单体系

### 3.1 表面层级、圆角梯度与间距 Token

- **禁止嵌套卡片**：一个区域已是独立圆角卡片时，内部通过留白与分区标题组织，禁止再套一层带边框阴影的卡片。
- **圆角梯度**：
  - 模态弹窗外壳与对话输入壳：`20px`（`rounded-[20px]`）
  - 独立卡片、配置分组与下拉浮层容器：`16px`（`--radius-group: 16px` / `rounded-2xl`）
  - 输入框、选择器触发器、下拉选项行、列表选中行：`rounded-xl`（`10px–12px`）
  - 按钮、页签、徽章、深色 Tooltip、开关与头像：`rounded-full`（全胶囊/圆形）
  - 用户聊天气泡：`18px`
- **阴影克制**：仅使用三档语义阴影——`shadow-soft`（按钮、输入框、配置卡片）、`shadow-card`（独立内容卡片、对话输入壳）、`shadow-elevated`（模态弹窗、下拉浮层、Tooltip）。
- **间距 Token**（定义于 `globals.css`）：`--space-inset: 16px`、`--space-inset-lg: 20px`、`--space-group: 12px`、`--radius-group: 16px`。

### 3.2 圆角卡片配置表单（禁止逐行横分隔线）

配置页与详情编辑器（设置页、原始表编辑器、结果表编辑器、自动化编辑器、云端连接数据源、向导页与常规表单弹窗）统一采用**中性灰画布上的纯白圆角卡片**：

- **画布与卡片容器**：滚动容器挂 `.ui-config-flush`（底色 `bg-background-secondary`，内边距 `16px`），内部每个分组使用 `.ui-group`、`configCardClass` 或 `SettingsSection`（`rounded-2xl border border-border-muted bg-surface shadow-soft`，组间距 `12px`）。
- **无逐行横分隔线，无标签竖线**：
  - 分组标题 `.ui-group-title`（或 `configSectionTitleClass`）：透明底、`13px` 半粗 `text-text-primary`，**`border-bottom: 0`**。
  - 属性行 `.ui-form-row`（或 `SettingsItemRow`）：两列网格（默认 `124px minmax(0, 1fr)`，宽标签 `.ui-form-row-wide` 为 `200px`，设置页 `164px`），最小行高 `44px`，**`border-bottom: 0`**；标签列 `.ui-form-label` 透明底、`text-text-secondary`、**`border-right: 0`**。
  - **严禁在配置属性行之间添加逐行 `1px` 横分隔线**，也禁止用贴边网格竖线把表单切成格子；区块之间通过卡片间距自然隔离，卡内通过行间距与清晰圆角控件建立节奏。
- **圆角独立控件**：表单内的输入框、下拉触发器（`button[role="combobox"]`）、日期选择器与 `.ui-flush-control` 均呈现清晰的圆角控件边界（`min-height: 36px; border: 1px solid var(--color-border-muted); border-radius: 10px; background: var(--color-surface)`），悬停切换 `border-border` + `bg-surface-hover`；内嵌提示词框（`.ui-composer-flush`）采用 `rounded-[14px]` 边框与聚焦外环。
- **胶囊强调操作**：卡片内与顶栏的「+ 添加…」「立即运行」「更改数据源」等强调操作使用 `.ui-accent-cell` 或 `pillAccentClass`（圆角胶囊、`text-accent`、悬停 `bg-accent-muted`）。
- **卡片底栏**：需要组级操作或状态提示时（如 `SettingsCardFooter`），仅在卡片底部使用单条 `border-t border-border-subtle` 分隔，左侧状态提示、右侧右对齐胶囊按钮组。

### 3.3 高密度数据表与算子参数栅格（特例边界）

仅以下两类**强结构化二维数据界面**保留紧凑网格与 `36px` 行高：

- **数据列表与数据预览表（`.data-list-table` / `GlassDataGridPreview`）**：粘性表头与数据行统一 `36px` 高、`1px` 细列分隔线，外层坐落在纯白表面中。
- **算子多列参数表（`.opg-frame` / `workflow-forms/shared/form-grid.css`）**：数据加工算子内部的复杂字段映射、条件过滤与聚合配置仍共享 `FormGrid` 单 Grid 列对齐（`36px` 数据行、错误单元格 `.err` + 整行错误条 `.erow`、常显行操作按钮），但其中弹出的所有下拉菜单、字段选择器与主确认按钮均遵循纯白圆角浮层与炭黑主 CTA 规范。

---

## 4. 导航、工具栏、弹窗外壳与 `pill-styles.ts`

### 4.1 公共胶囊与卡片样式助手（`src/renderer/components/ui/pill-styles.ts`）

所有胶囊按钮、圆形图标按钮、弹窗底栏、深色 Tooltip 与配置卡片均应优先复用 `src/renderer/components/ui/pill-styles.ts`（同时由 `src/renderer/components/ui` 统一导出），禁止在业务组件中重复拼写长串样式：

| 导出助手名称              | 用途与视觉约定                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pillPrimaryClass`        | 主 CTA 胶囊按钮：`h-9 rounded-full bg-cta text-cta-foreground shadow-soft hover:bg-cta-hover`                                                          |
| `pillSecondaryClass`      | 次级描边胶囊按钮：`h-9 rounded-full border border-border bg-surface text-text-primary shadow-soft hover:bg-surface-hover`                              |
| `pillGhostClass`          | 透明幽灵胶囊按钮：`h-9 rounded-full text-text-secondary hover:bg-surface-hover hover:text-text-primary`（如「返回加工列表」）                          |
| `pillAccentClass`         | 强调浅底胶囊按钮：`h-9 rounded-full bg-accent-muted text-accent hover:bg-accent/15`（如「AI 生成」）                                                   |
| `pillDangerClass`         | 危险主操作胶囊按钮：`h-9 rounded-full bg-error text-error-foreground shadow-soft hover:bg-error/90`                                                    |
| `roundIconButtonClass`    | 圆形图标按钮：`h-8 w-8 rounded-full text-text-secondary hover:bg-surface-hover hover:text-text-primary`（关闭、`⋮`、编辑标题等）                       |
| `pillFooterClass`         | 弹窗右对齐胶囊底栏：`flex items-center justify-end gap-2.5 pt-3`                                                                                       |
| `darkPillTooltipClass`    | 深色胶囊悬浮提示：`rounded-full bg-tooltip px-3 py-1.5 text-[12px] font-medium text-tooltip-foreground shadow-elevated dark:border dark:border-border` |
| `configCardClass`         | 配置分组卡片外壳：`rounded-2xl border border-border-muted bg-surface shadow-soft`                                                                      |
| `configSectionTitleClass` | 配置卡片标题：`text-[13px] font-semibold text-text-primary`                                                                                            |

### 4.2 工具栏、顶栏与页签（禁止 `h-full border-l` 贴边切分单元）

- **顶栏高度一致**：主工作区页签栏与编辑器顶栏统一为 `h-12`（`48px`），确保列表与编辑器切换时无纵向跳动。
- **独立胶囊操作，禁止贴边竖线格**：工具栏与编辑器顶栏按钮一律使用胶囊按钮（`pillPrimaryClass` / `pillSecondaryClass` / `pillGhostClass` / `pillAccentClass` / `roundIconButtonClass`）加 `gap-1.5`～`gap-2.5` 排布；**严禁使用 `h-full rounded-none border-l` / `border-r` 全高贴边竖线切分单元格**。
- **圆角胶囊页签**：`TabsList` 采用 `rounded-full border border-border-muted bg-surface-muted p-1`，`TabsTrigger` 采用 `rounded-full`（激活态 `bg-accent-muted text-accent shadow-soft`，未激活 `text-text-secondary hover:bg-surface-hover hover:text-text-primary`）。
- **深色胶囊 Tooltip**：图标按钮、侧栏活动轨入口与标题栏辅助控件统一采用 `darkPillTooltipClass`（或 `.dark-pill-tooltip`）呈现高对比度深色胶囊提示，不使用浅色方框 tooltip。

### 4.3 左侧活动轨与任务侧栏（禁止左侧强调竖条）

- **左侧活动轨（`SidebarActivityRail`）**：采用画布底色 `bg-background-secondary`，右侧单条 `1px border-border-muted` 分隔主舞台；macOS 顶部保留 `48px` 拖拽区（`trafficLightPosition { x: 16, y: 17 }`，不显示 Logo）。激活导航图标为圆形主色徽标（`bg-accent text-accent-foreground shadow-soft`），悬停通过 `darkPillTooltipClass` 显示名称。
- **无横向分隔线与无左侧竖条**：
  - 导航、搜索、置顶、项目与任务列表均不使用横向分隔线，仅底栏上方保留 `1px` 分隔线。
  - 任务行采用圆角选中态（`rounded-xl`，当前选中为 `bg-accent-muted text-accent font-medium`，多选态追加 `ring-1 ring-inset ring-accent/25`，悬停 `bg-surface-hover`）；**严禁在选中行左侧绘制 `2px` 强调竖条**。
  - 项目分组标题为静态弱字 `11.5px` 半粗（`text-text-muted`）；项目头用 `Folder` / `FolderOpen` 单图标位区分展开折叠，不显示真实路径或任务数。

### 4.4 弹窗外壳与底栏规范（`20px` 圆角 + 右对齐胶囊底栏）

- **统一 `20px` 圆角外壳**：所有模态弹窗基于 `ui/Dialog`（内置 Portal、焦点陷阱、多弹窗栈管理、Esc 与 `busy` 防误关），外壳默认 `rounded-[20px] border border-border bg-surface p-6 shadow-elevated`。自定义分区域弹窗（`p-0`）须保留 `rounded-[20px] border border-border bg-surface shadow-elevated`，并配充裕内边距（顶栏与底栏 `px-6`，正文区 `px-6`）。
- **右对齐胶囊底栏（禁止 50/50 均分贴边底栏）**：所有弹窗底部按钮统一使用 `DialogFooter`、`pillFooterClass` 或 `.ui-footer-split`（均已统一为 `flex items-center justify-end gap-2.5`），次级/取消按钮（`pillSecondaryClass` / `Button variant="secondary"`）居左，主操作按钮（`pillPrimaryClass` 炭黑主 CTA 或 `pillDangerClass`）居右。**严禁使用旧版 50/50 均分贴边直角底栏。**

---

## 5. 字体与信息层级

- **字体栈**：
  - 无衬线：`'PingFang SC', 'Inter', 'SF Pro Text', 'Microsoft YaHei UI', 'Noto Sans SC', sans-serif`
  - 等宽：`'JetBrains Mono', 'SF Mono', 'Menlo', monospace`（代码预览、表达式、版本号、日志与数值列）
- **字号梯度**：
  - 页面与弹窗主标题：`15px–18px`，`font-weight: 600`
  - 正文、对话内容与常规表单控件：`13px–14px`，`font-weight: 400`
  - 紧凑工具栏、列表与算子控件：`12px–12.5px`
  - 分组标题、表头、徽章与辅助标签：`11.5px–12px`
- **字重克制**：正文 `400`，按钮/导航/标签/强调 `500`，标题 `600`；正文不使用 `700+` 粗黑。
- **信息色阶**：主值 `text-text-primary`，标签与辅助说明 `text-text-secondary`，占位符与时间戳 `text-text-muted`；列表数字与计数列统一使用 `tabular-nums`。

---

## 6. 通用控件原语与选型规则

### 6.1 基础原语层（`src/renderer/components/ui/`）

新代码一律优先从 `src/renderer/components/ui` 导入基础原语与 `pill-styles.ts` 助手，禁止裸写重复样式；样式合并统一使用 `cn()`（`tailwind-merge`）。`components/Glass*` 仅作既有调用点的兼容封装，不再用于新代码。

| 原语                      | 关键能力与样式约定                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                  | 全胶囊圆角（`rounded-full`）；`variant`: `primary`（炭黑主 CTA `bg-cta text-cta-foreground`）/ `secondary`（纯白描边）/ `ghost` / `danger` / `danger-outline`；`size`: `sm(28px)` / `md(32px)` / `lg(36px)` / `icon(32×32)`；内置 `loading` 态与 `focus-visible` 环。                                                                                                                                     |
| `Input`                   | 默认 `h-9 rounded-xl border border-border bg-surface px-3 text-ui-body text-text-primary placeholder:text-text-muted`，支持 `error` 态自动切换错误边框与 focus ring。                                                                                                                                                                                                                                     |
| `Select` / `DropdownMenu` | 基于 Radix；触发器 `h-9 rounded-xl border border-border bg-surface`；弹层统一为**纯白圆角浮层**（`rounded-2xl border border-border bg-surface p-1.5 shadow-elevated`）与圆角选项行（`rounded-xl`，悬停 `bg-surface-hover`，选中 `bg-accent-muted text-accent font-medium` + `Check`）；导出标准类（`selectTriggerClass`、`selectContentClass`、`selectItemClass`、`menuContentClass`、`menuItemClass`）。 |
| `Switch`                  | 基于 Radix，支持 `md` / `sm`，开启为 `bg-accent`，关闭为 `bg-surface-active`。                                                                                                                                                                                                                                                                                                                            |
| `Dialog`                  | 默认 `rounded-[20px] border border-border bg-surface p-6 shadow-elevated`，含 `DialogHeader` / `DialogTitle` / `DialogDescription` / `DialogBody` / `DialogFooter`（右对齐胶囊底栏），默认不点击遮罩关闭（`closeOnOverlayClick={false}`）。                                                                                                                                                               |
| `Badge`                   | `tone`: `default` / `accent` / `success` / `warning` / `error`，`rounded-full` 紧凑胶囊标签。                                                                                                                                                                                                                                                                                                             |
| `Tabs`                    | 语义化 Radix Tabs，`TabsList` 为 `rounded-full bg-surface-muted p-1`，`TabsTrigger` 为 `rounded-full` 胶囊页签。                                                                                                                                                                                                                                                                                          |
| `InlineBanner`            | `tone`: `info` / `success` / `warning` / `error`，`rounded-2xl` 圆角容器；用于页内持久提示（优先替代瞬时 Toast），支持 `detail` 折叠原始技术报错和 `actions` 操作区。                                                                                                                                                                                                                                     |
| `Kbd`                     | 快捷键徽章（`xs` / `sm`），`bg-surface` + 细边框。                                                                                                                                                                                                                                                                                                                                                        |

### 6.2 控件选型强制约定

- **分段控件 vs 下拉框**：
  - 分段控件（胶囊页签）**仅用于** 2–3 个简短、互斥且值得同时看到的选项（如 复用 / AI 生成、浅色 / 深色 / 跟随系统）。
  - 以下场景**一律使用圆角下拉框（`Select` / `GlassSelect`）**：≥4 个选项；文案较长；实体列表（表、数据加工、模型、空间/项目）；超过 3 个值的频率/类型/模式；非多选的星期选择；自动化「触发方式」「执行频率」「处理方式」「失败时」「写入方式」；排序方式 / 状态筛选；表格中逐行重复的选择。
- **多选控件**：
  - 少量开关型多选（如执行星期）使用多选切换按钮。
  - 字段/选项多选统一复用 `workflow-forms/shared/GlassOptionMultiSelect`，已选标签统一通过 `GlassValueChip` / `GlassOverflowTagList` 渲染，禁止手写内联 chip 复刻。
- **图标**：统一使用 `lucide-react`，尺寸常规为 `h-3.5 w-3.5`（紧凑行/工具栏）或 `h-4 w-4`（导航/弹窗），所有「更多」菜单触发图标统一使用竖向 `⋮`（`MoreVertical`），禁止用字符符号代替图标。

---

## 7. 重点页面专项规则

### 7.1 对话页（ChatView）

- **静默标题栏**：高 `h-12`，采用 `glass-panel-header titlebar-drag` 网格居中显示会话标题，右侧仅展示必要状态（如 MCP 连接数胶囊）与上下文面板切换圆形按钮（悬停使用 `darkPillTooltipClass`）；滚动后浮现「回到顶部」胶囊按钮。
- **阅读宽度**：消息流与底部输入栏统一最大宽度 `max-w-[980px]`。
- **消息呈现**：用户消息为右对齐、无边框圆角浅底气泡（`.message-user`，`18px` 圆角、`bg-accent-muted`）；助手回复直接平铺排版（`.prose-chat`，`14px / 1.72` 行高），强调词与链接使用 `--color-accent-text` 系色值。
- **底部输入壳**：`.chat-composer-panel`（`20px` 圆角、纯白 `bg-surface`、`border-border-muted` + `shadow-card`，聚焦时主色边框 + `3px` 柔光环）；底栏工具按钮使用胶囊态 `.composer-flat-button` / `.composer-flat-pill`（`rounded-full`）；权限策略、工作目录、模型选择器与技能提示浮层统一采用**纯白圆角浮层**（`rounded-2xl bg-surface p-1.5 shadow-elevated`）与 `rounded-xl` 选项行。

### 7.2 数据加工编辑器（PipelineEditor / WorkflowCanvas / AI 生成弹窗）

- **顶栏与「返回加工列表」按钮（`PipelineHeader`）**：
  - 顶栏为 `h-12 border-b border-border-subtle bg-surface px-3`，左右两端通过 `gap` 自然留白，不设贴边竖线分隔单元。
  - 左侧「返回加工列表」按钮采用**幽灵胶囊按钮**（`pillGhostClass`，`h-8 px-3 text-xs`），**严禁在右侧加竖分隔线（无 `border-r`）或固定宽度贴边格**；紧随其后展示可内联编辑的流程标题与 `roundIconButtonClass` 编辑按钮。
  - 右侧操作区全部使用独立胶囊按钮：AI 生成（`pillAccentClass`）、保存（`pillSecondaryClass`）、试运行（`pillSecondaryClass`，运行中切换 `pillAccentClass`）、保存并运行（`pillPrimaryClass` 炭黑主 CTA）与更多菜单（`roundIconButtonClass`）。
- **画布工具栏与算子面板（`WorkflowCanvas` / `WorkflowOperatorPalette`）**：
  - 画布顶栏与左侧算子搜索栏保持 `h-11`（`44px`，与 `flatToolbarRowClass` 一致）等高对齐；画布顶栏采用圆角胶囊节点操作按钮（复制/禁用/删除）与右侧 `rounded-full border border-border-muted bg-surface-muted/60 p-0.5` 胶囊图标分组条（撤销/重做、自动整理、缩放/适配/小地图）。
  - 左侧算子面板顶部使用 `rounded-xl` 搜索框，分组与算子条目使用 `rounded-xl` 柔和圆角行（悬停 `bg-accent-muted text-accent`，**严禁左侧 `2px` 强调竖条**）。
  - 画布与算子配置中的全部下拉选择、更多菜单、代码补全与弹层统一为**纯白圆角浮层**（`rounded-2xl` / `12px` 圆角 + `border-border-muted` + `shadow-elevated`）；SQL 算子与结构化表达式页签均以中性灰画布托举单张满高纯白圆角卡片（`rounded-2xl`）。
- **工作流画布视觉**：基于 React Flow（`.workflow-react-flow`），使用 `--workflow-canvas-dot` 低对比度点阵、`--workflow-edge` 中性连线；算子节点采用 `rounded-xl border bg-surface shadow-soft` 卡片，选中边与节点使用 `--color-accent`（禁止写死蓝色）；小地图采用 `12px` 圆角（`borderRadius: 12`）。
- **AI 生成弹窗（`DataPipelineAiGenerateDialog`）**：
  - 外壳为 `rounded-[20px]` `Dialog`（`max-w-[560px] p-0 border border-border bg-surface shadow-elevated`）。
  - 留白舒朗：顶栏 `px-6 pb-3 pt-5` 配 `roundIconButtonClass` 关闭按钮；正文 `DialogBody` 为 `px-6 py-2`，字段块之间 `space-y-3.5`，标签与控件之间 `space-y-1.5`；输入/选择器采用 `h-9 rounded-xl border border-border bg-surface shadow-soft`，需求提示词框采用 `rounded-2xl border border-border bg-surface shadow-soft`。
  - 底栏 `px-6 pb-5 pt-4` 采用右对齐胶囊按钮组（`pillSecondaryClass` 取消 + `pillPrimaryClass` 炭黑主 CTA 提交）。

### 7.3 自动化编辑器与云端资源加载报错

- **配置卡片布局**：执行项目、触发条件与动作链分组均置于中性灰画布上的纯白圆角卡片中，属性行之间不加逐行横分隔线。
- **云端资源加载报错收敛（紧凑去重红底胶囊）**：
  - 当自动化编辑器加载云端空间、项目、表或网盘文件列表失败时，**不得**在表单多个字段下方重复渲染全宽报错行或红底横幅；
  - 所有云端资源加载错误应**去重合并**，以一枚**紧凑红底胶囊（含报错摘要与一键重试按钮）紧跟在顶栏标题之后**呈现，保持配置区域整洁且用户可随时重试恢复。

### 7.4 列表页、原始表 / 结果表编辑器与空状态

- **数据列表与数据预览网格（`GlassDataGridPreview`）**：用于列表与原始表/结果表的「数据」页签，保持简洁底部分页栏（`data-testid="grid-pager"`），上方不额外堆叠冗余操作条。
- **原始表页签**：底部保留「配置 / 数据 / 自动化」三个页签，不设「关联设置」页签。
- **AI 自定义规则 / 脚本工作台**：步骤条采用 `›` 文本面包屑（无冗余 chip 背景）；生成阶段错误保留在日志流中并提供清晰重试入口。
- **空状态**：只保留图标、简短结论与最多一个主要胶囊操作，不写长段说明。

---

## 8. 工程实现与验收清单

- **优先沉淀公共层**：优先修改 `globals.css` Token、`components/ui` 原语与 `pill-styles.ts` 公共类，避免在业务页面复制大段样式。
- **本地组件预览**：运行 `vite dev` 并访问 `/preview-ui.html`，可一次性核验所有基础原语在浅色/深色与 5 套强调色系下的状态。
- **必查验收项**：
  1. **高对比度校验**：浅色（`#F4F5F7` 画布 / `#FFFFFF` 表面 / `#111318` 主字 / `#4B5059` 次字 / `#6A707C` 弱字）与深色（`#0D0F13` / `#12151B` / `#1B1F28` / `#F3F5F8` / `#B4BCC9` / `#848D9E`）以及 `mint`（默认）/ `lake` / `lavender` / `orange` / `rose` 五套色系下，文字与实心按钮对比度均 ≥4.5:1，无「灰底浅灰字」。
  2. **圆角控件与弹窗形态校验**：弹窗 `20px` 圆角、按钮胶囊形 + 炭黑主 CTA、弹窗底栏右对齐胶囊（无 50/50 均分贴边底栏）、卡片/输入框/菜单/页签圆角纯白、Tooltip 为深色胶囊、「更多」菜单统一使用竖向 `⋮`（`MoreVertical`）。
  3. **去噪规则校验**：配置表单无逐行横分隔线、工具栏与顶栏无 `h-full border-l` 贴边竖线切分单元、选中行无左侧强调竖条、无硬编码主题色、无毛玻璃/渐变/发光/嵌套卡片。
  4. **专项页面校验**：自动化云端资源加载报错收敛为顶栏标题后的紧凑去重红底重试胶囊；数据加工编辑器为圆角工具栏、纯白圆角弹层、「返回加工列表」无右侧竖线的幽灵胶囊与留白舒朗的 AI 生成弹窗。
  5. **回归测试**：运行 `tests/renderer/crisp-contrast-design-system.test.ts` 及相关渲染层样式回归测试，确保高对比度 Token、默认 `mint` 强调色、`pill-styles.ts` 导出与规范约束不被破坏。
