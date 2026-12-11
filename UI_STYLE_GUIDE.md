# 九思助理 UI 风格规范

九思助理采用**明亮、留白、圆润、中性灰 + 绿色点缀**的桌面工作台视觉体系（参照千问办公的设计语言；不复用其 Logo、品牌名与插画资源）。所有新增页面、组件开发与界面改造均须遵循本规范。

---

## 1. 设计原则

- **明亮通透**：内容区纯白（`#fff`），侧栏 / 标题栏为极浅灰（`#f8f8f8`），仅用 `1px` 浅灰线（`#e1e1e1`–`#ebebeb`）分隔大区域（不分隔配置项）；版面留白充足、层级靠字号字重与灰阶区分。
- **圆润一致**：输入框 `20px`、弹窗 `20px`、卡片 / 设置分组 `12–16px`、按钮与标签为全胶囊（`rounded-full`）、菜单项 `8px`。仅页面级数据列表表格保持贴边直角。
- **克制的阴影**：只有输入框（composer）、下拉菜单、弹窗、提示条带柔和阴影；弹窗遮罩为浅灰压暗（`bg-black/20`）。禁止渐变、毛玻璃、发光与描边特效。
- **绿色点缀、炭黑主操作**：绿色主色（默认 `#26c265`）用于 Logo 标记、开关、对勾、发送按钮与选中标记；主按钮统一为**炭黑胶囊**（`bg-primary text-primary-foreground`）；次级按钮为白底细边胶囊；幽灵按钮无底色。
- **去解释化配置**：配置界面只展示**配置项、当前值和必要状态**；确需说明时用一行灰色小字（`12px text-text-muted`）或帮助入口，不写大段解释。
- **结构稳定优先**：视觉改版不改变既有信息架构、文案、分栏与交互路径。

---

## 2. 主题体系与语义 Token

所有颜色、表面、边框与阴影定义在 `src/renderer/styles/globals.css`，经 `tailwind.config.js` 映射为语义类（支持透明度修饰符，如 `bg-accent/25`）。**严禁在组件中硬编码色值或为单一主题写条件样式。**

### 2.1 明暗模式与色系

- `:root` 为深色中性灰，`:root.light` 为浅色中性灰；两者都不带色相。
- 色系（`data-accent-theme`）只替换主色相关 Token（`--color-accent*`、`--color-brand-mark`），**不再给中性色染色**。`mint`（绿色，无属性时的基线）为新安装默认值；`lake` / `lavender` / `orange` / `rose` 保留为可选色系。

### 2.2 核心语义 Token（浅色）

| Token                                             | 值                                | 用途                                    |
| ------------------------------------------------- | --------------------------------- | --------------------------------------- |
| `--color-background`                              | `#ffffff`                         | 主内容区                                |
| `--color-background-secondary` / `--app-backdrop` | `#f8f8f8`                         | 标题栏、左侧导航栏、任务栏              |
| `--color-surface`                                 | `#ffffff`                         | 卡片、浮层、输入框、弹窗                |
| `--color-surface-muted`                           | `#f6f6f6`                         | 设置分组卡片、`.ui-group` 底色          |
| `--color-surface-hover` / `-active`               | `#f2f2f2` / `#e9e9e9`             | 悬停 / 选中（导航选中项、选中页签胶囊） |
| `--color-border` / `-muted` / `-subtle`           | `#e1e1e1` / `#e7e7e7` / `#ebebeb` | 分区线、控件边                          |
| `--color-text-primary` / `-secondary` / `-muted`  | `#141414` / `#5c5c5c` / `#959595` | 正文 / 次要 / 说明与占位                |
| `--color-accent` / `-hover` / `-muted`            | `#26c265` / `#20a656` / `#e6f7ed` | 开关、对勾、发送、选中标记              |
| `--color-accent-text`                             | `#1a8f4b`                         | 绿色强调文字（满足对比度）              |
| `--color-primary` / `-hover` / `-foreground`      | `#333333` / `#1f1f1f` / `#ffffff` | 主按钮、导航栏激活图标圆底              |
| `--color-tooltip` / `-foreground`                 | `#333333` / `#ffffff`             | 深色胶囊提示                            |
| `--color-error`                                   | `#e52222`                         | 危险操作、错误                          |

### 2.3 阴影

`--shadow-soft`（胶囊芯片、轻浮起）、`--shadow-card`（输入框）、`--shadow-elevated`（菜单、弹窗）。列表、表格、设置卡片不加阴影。

---

## 3. 字体与排版

- 字体栈为系统字体：`-apple-system, BlinkMacSystemFont, Inter, Segoe UI, PingFang SC, Microsoft YaHei UI, Noto Sans SC…`，**不从网络加载字体**。
- 欢迎页问候：`24px / 700`，左对齐于输入框上方，副标题 `14px text-text-secondary`。
- 页面 / 设置页标题：`22px / 600`；分组标题 `13–14px / 600`。
- 常规 UI 文本 `13px`（`text-ui-body`），标签 `12px`，说明 `12px text-text-muted`。

---

## 4. 布局与导航

### 4.1 外框

- 标题栏 `h-10 bg-background-secondary`，底部 `1px` 分隔线；窗口按钮为 `48px` 幽灵单元。
- 左侧窄栏（`w-14`）：图标置于 `36px` 圆形内，下方 `11px` 标签；**激活项为炭黑实心圆**（`bg-primary text-primary-foreground`），悬停为浅灰圆。悬停提示为深色胶囊（`bg-tooltip text-tooltip-foreground rounded-full`）。
- 任务栏（`w-[15.5rem] bg-background-secondary`）：「新建任务」为 `h-10` 浅灰胶囊，左侧白色圆形 `+` 图标，右侧淡色快捷键徽章；会话行 `h-8 rounded-full`，选中为 `bg-surface-active`（无左侧色条）。

### 4.2 页签与工具栏

- 工作区顶部页签（数据 / 自动化等，`underlineTabTriggerClass`）为**胶囊页签**：未选中 `text-text-muted`，选中 `bg-accent-muted text-accent`，无下划线、无竖向分隔。
- 次级工具栏、搜索栏为 `40–44px` 行高、无底线；工具栏操作为胶囊或圆形图标按钮。

### 4.3 弹窗、菜单与提示

- `Dialog`：`rounded-[20px] p-5 shadow-elevated`、无边框，遮罩 `bg-black/20`（深色模式 `bg-black/50`）；标题 `17px / 600`；右上角关闭为 `32px` 圆形幽灵按钮。
- 设置弹窗：左侧白底导航（顶部「设置」标题、灰色分组名、组间内缩分隔线、`h-8 rounded-lg` 导航项，选中 `bg-accent-muted text-accent`）；右侧大标题 + 内容区内缩 `20px`，每组为 `#f6f6f6` 圆角卡片（`.ui-group`，`14px` 圆角），行内左侧标签、右侧控件（白底胶囊下拉 / 输入）。
- `DropdownMenu` / `Select` 浮层：白底 `rounded-xl border-border-subtle p-1.5 shadow-elevated`，选项行 `rounded-lg px-2.5 py-1.5`，悬停 `bg-surface-hover`，选中项用绿色 `Check` 标记。
- 提示（tooltip）为深色胶囊。

---

## 5. 组件形态速查

- **按钮**：`Button` 全尺寸为胶囊（`rounded-full`）；`primary` = 炭黑，`secondary` = 白底 `1px` 灰边，`ghost` = 透明，`danger` = 红底。
- **输入框**：`Input` 为 `h-8 rounded-full` 白底灰边，聚焦只加深边框，不加彩色外环。
- **开关**：`Switch` 开为绿色、关为浅灰，`42×24`。
- **徽章**：`Badge` 为全胶囊小标签。
- **卡片 / 分组**：`.ui-group` 浅灰圆角无边卡片；`.ui-form-row` 行内缩 `16px`、统一 `40px` 行高、**行间无分隔线**（只靠留白），标签 `13px text-text-primary` 无底色。
- **算子配置网格**（`form-grid.css`）：`.opg-frame` 为内缩 `12px` 的 `16px` 圆角浅灰卡片；单元格无网格线，控件单元（`.ctl`）为白底细边胶囊，分段选项（`.opt`）为胶囊、选中为白底主题色字，错误 / 提示行为 `10px` 圆角横幅，行操作为圆形图标按钮。

---

## 6. 通用控件原语与选型规则

新代码一律优先从 `src/renderer/components/ui` 导入基础原语（`Button`、`Input`、`Select`、`DropdownMenu`、`Switch`、`Dialog`、`Badge`、`Tabs`、`InlineBanner`、`Kbd`），禁止裸写重复样式；样式合并统一使用 `cn()`。`components/Glass*` 仅作既有调用点的兼容封装。

### 6.2 控件选型强制约定

- **分段控件 vs 下拉框**：
  - 分段控件**仅用于** 2–3 个简短、互斥且值得同时看到的选项（如 复用 / AI 生成、浅色 / 深色 / 跟随系统）。
  - 以下场景**一律使用占满单元的下拉框（Select）**：≥4 个选项；文案较长；实体列表（表、数据加工、模型、空间/项目）；超过 3 个值的频率/类型/模式；非多选的星期选择；自动化「触发方式」「执行频率」「处理方式」「失败时」「写入方式」；排序方式 / 排序与状态筛选；表格中逐行重复的选择。
- **多选控件**：
  - 少量开关型多选（如执行星期）使用多选切换按钮。
  - 字段/选项多选统一复用 `workflow-forms/shared/GlassOptionMultiSelect`（支持 `overflow: collapse | scroll`、`dropdown: portal | inline`、`onClear` 及受控开关），已选标签统一通过 `GlassValueChip` / `GlassOverflowTagList` 渲染，禁止手写内联 chip 复刻（受 `glass-overflow-tag-list.test.ts` 保护）。
- **胶囊按钮 class 常量**：无法直接使用 `Button` 的位置（grid 单元、条件 class 拼接等）统一引用 `components/ui/pill-styles.ts`：`pillPrimaryClass`（炭黑主按钮）、`pillSecondaryClass` / `pillGhostClass` / `pillAccentGhostClass`、`pillDangerClass`、`roundIconButtonClass`（圆形图标按钮/关闭）、`pillFooterClass`（右对齐留白底栏）、`darkTooltipClass`（深色胶囊提示）。禁止再写 `h-full border-l` 竖线分隔单元、`divide-y` 行线、`shadow-[inset_2px_0_0_…]` 左侧强调条或 `bg-accent` 实色主按钮（受 `tests/renderer/finish-remaining-ui-gaps.test.ts` 保护）。
- **图标**：统一使用 `lucide-react`，尺寸常规为 `h-3.5 w-3.5`（紧凑行/工具栏）或 `h-4 w-4`（导航/弹窗），禁止用字符符号代替图标。

---

## 7. 重点页面专项规则

### 7.1 对话页（ChatView）

- **静默标题栏**：高 `h-12`，采用 `glass-panel-header titlebar-drag` 网格居中显示会话标题，左侧不显示应用名，右侧仅展示必要状态（如 MCP 连接数）与辅助操作；滚动后在标题栏下方浮现「回到顶部」轻胶囊。
- **阅读宽度**：消息流与底部输入栏统一最大宽度 `max-w-[980px]`。
- **消息呈现**：用户消息为右对齐、无边框中性浅灰气泡（`.message-user`，`20px` 圆角、`bg-surface-hover`）；助手回复直接平铺排版（`.prose-chat`，`14px / 1.75` 行高），强调词与链接使用 `--color-accent-text` 系色值。
- **底部输入壳**：`.chat-composer-panel`（`20px` 圆角、白底、`1px` 浅灰边 + 柔和 `shadow-card`，聚焦不加彩色外环；对话页最小高度 `128px` / `sm:140px`，欢迎页文本框 `96px–220px` 自适应）；底栏为 `h-8 rounded-full` 幽灵按钮（`.composer-flat-button` / `.composer-flat-pill`，文字 + `ChevronDown`），右侧为 `36px` 圆形发送按钮：无内容时浅绿（`bg-accent/25`），有内容时饱和绿（`bg-accent`）。权限策略、工作目录、模型选择器与技能提示浮层统一为白色圆角浮层（`rounded-xl p-1.5 shadow-elevated`）+ `rounded-lg` 选项行。

### 7.2 列表页与数据网格

- **统一紧凑列表表**：使用 `.glass-table.ui-table-flush` + `.data-list-table`（页面级列表贴边铺满内容区、粘性浅灰表头 `32px`、数据行 `36px`、`1px` 浅灰分隔线、悬停 `bg-surface-hover`）；表格是唯一保留直角贴边的区域；通过 `.data-list-table-shell` + `data-list-filler` 占位行撑满列表视口。
- **数据预览网格（`GlassDataGridPreview`）**：用于原始表/结果表的「数据」页签，仅保留底部分页栏（`data-testid="grid-pager"`），上方不额外堆叠搜索/筛选/导出栏。

### 7.3 原始表 / 结果表 / 自动化编辑器

- **原始表页签**：底部仅设「配置 / 数据 / 自动化」三个页签，不设「关联设置」页签；自动化关联统一在「自动化」页签维护（圆角卡片 + 胶囊控件，无逐行横线）。
- **AI 自定义规则 / 脚本工作台**：步骤条采用 `›` 文本面包屑（无 chip 背景）；生成阶段的错误保留在日志流中并用胶囊「重新生成」按钮处理，不额外弹出红底横幅；代码审查区顶栏使用胶囊操作按钮。
- **空状态**：只保留简短结论与最多一个主要操作，不写长段说明。

### 7.4 工作流画布

- 基于 React Flow（`.workflow-react-flow`），使用 `--workflow-canvas-dot` 低对比度点阵、`--workflow-edge` 中性连线；选中边、连接线与重连锚点使用 `--color-accent`（禁止写死蓝色）。小地图采用 `1px` 浅灰细框、无阴影。

---

## 8. 工程实现与验收清单

- **优先沉淀公共层**：优先修改 `globals.css` Token、`components/ui` 原语和 `data-view/shared.tsx` 布局类，避免在业务页面复制大段样式。
- **本地组件预览**：运行 `vite dev` 并访问 `/preview-ui.html`，可一次性核验所有基础原语在浅色/深色与 5 套色系下的状态。
- **必查验收项**：
  1. 浅色、深色以及 `mint` / `lake` / `lavender` / `orange` / `rose` 五套色系下正文与主按钮（炭黑胶囊）对比度 ≥4.5:1；绿色主色只承载图标、开关、对勾、发送按钮等非正文元素，强调文字使用 `--color-accent-text`。
  2. 无硬编码主题色、无毛玻璃/渐变/发光、阴影只出现在输入框/浮层/弹窗、无配置项下冗余说明文案。
  3. 焦点可见性（键盘 Tab/Esc）、下拉/弹层定位不遮挡、窄窗口与侧栏折叠无溢出截断。
  4. 改动后至少回归检查：欢迎页、对话页、数据工作台（加工/原始表/结果表/云数据）、工作流画布、技能、自动化与设置页。
  5. 运行渲染层样式回归测试（`tests/*design*.test.ts`、`tests/dark-theme-palette.test.ts`、`tests/sidebar-project-ui.test.ts`、`tests/chat-view-layout.test.ts`、`tests/glass-overflow-tag-list.test.ts` 等），确保视觉规范约束不被破坏。

## 色系 (accent theme) visibility & ETL editor

- Charcoal (`bg-primary`) is only for primary action pills. Selection, active nav/tabs/rows, focus rings, switches, links, badges and the active activity-rail icon must use `accent` / `accent-muted` tokens so the 色系 setting stays visible. Never hardcode a green/lavender hex or rgba; use `var(--color-accent*)` / `rgb(var(--color-accent-rgb) / a)`.
- Every accent theme (mint, lake, lavender, orange, rose) needs both a `:root:not(.light)[data-accent-theme=X]` and a `:root.light[data-accent-theme=X]` block; `tests/dark-theme-palette.test.ts` enforces it.
- 数据加工 editor toolbars use pill cells (`rounded-full`, h-8 in an h-10/h-11 row), dropdowns/popovers are rounded white panels with rounded rows and soft shadows, and data grids keep dense square-free but readable cells.
