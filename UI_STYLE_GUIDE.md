# 九思助理 UI 样式开发指南

[开发约定](AGENTS.md) · [工作台设计说明](design.md) · [中文操作示例](README_zh.md) · [English walkthrough](readme.md)

九思助理是连接云端与本地的桌面工作台。**导航和首页承载山水风格，工作区让用户看清数据、当前选择与操作结果。** 从任务切到数据、从列表进入编辑器，用户应能判断正在处理哪个对象、下一步在哪里操作、如何回到原来的位置。

- 改颜色、尺寸或平台样式：[主题](#主题与颜色) · [布局](#窗口与排版)
- 改树、列表或预览：[选中与分页](#树形列表与分页)
- 改表单、编辑器或页面：[控件](#控件与表单) · [工作区](#工作区约定)
- 提交前：[验收清单](#验收清单)

## 主题与颜色

### 按职责选择样式入口

| 修改内容             | 入口                                                                                                                                                                                    | 开发约束                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 基础颜色、表面、阴影 | [globals.css](src/renderer/styles/globals.css) · [Tailwind 映射](tailwind.config.js)                                                                                                    | 颜色用语义变量；需要透明度时同步维护对应的 `-rgb` 分量。                         |
| 品牌、密度、选中标记 | [jade.css](src/renderer/styles/jade.css)                                                                                                                                                | 复用 `--jade-*` 和 `.jade-*`，不在页面重建色板。                                 |
| 平台字号与编辑器页签 | [mac-typography.css](src/renderer/styles/mac-typography.css) · [bottom-tabs.css](src/renderer/styles/bottom-tabs.css)                                                                   | 保持在[渲染层入口](src/renderer/main.tsx)加载，不能依赖先打开某个工作区。        |
| 页面特有布局         | [数据](src/renderer/components/data-view/workspace.css) · [自动化](src/renderer/features/automation/ui/automation.css) · [设置](src/renderer/components/settings/personal-settings.css) | 用模块选择器限定范围。不要为修一个列表改全局 `tr`、`button` 或 `aria-selected`。 |

### 让同一套组件适配五种色系

[App.tsx](src/renderer/App.tsx) 将外观应用到根元素。浅色为 `:root.light`，深色为没有 `.light` 的根元素。`system` 跟随系统实际明暗，不是第三套色板。不要在子树依据 `.light` 判断整页外观。

默认 `mint` 不设 `data-accent-theme`；`lake`、`lavender`、`orange`、`rose` 设置同名属性。导航、山水、按钮、开关、选中行和画布连线都要响应换色。不要在业务组件中判断色系、硬编码青绿或用反色滤镜处理整页。

默认 `mint`（森屿极简）以低饱和微青中性灰白为主底板，仅在导航激活态、强调文字、选中标记与主操作上精准点缀薄荷翠。浅色导航采用极简冷灰白底板 `#f0f3f2` 配浅薄荷激活圆底 `#dcf2ea` 与深薄荷图标 `#0c6656`，主操作按钮使用鲜明薄荷翠 `#0f7d65` 配纯白字（对比度 5.07:1，与其余四色系彩底白字风格一致），白底上的链接和图标使用薄荷翡翠 `#0c6c57`；深色模式采用统一微青石墨底板 `#0e1111` / `#171c1b`、深青激活圆底 `#1b3a34` 与柔和浅薄荷主操作按钮 `#98e5d3` 配深字。其余四个可选色系仍沿用各自强调色混合生成的深色导航渐变。

| 用途                 | 推荐写法                                                                                                             | 避免                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 画布、卡片、浮层     | `bg-background-secondary`、`bg-surface`、`border-border-muted`                                                       | 全部写成白底；卡片内再套有边框和阴影的卡片     |
| 主值、字段、辅助信息 | `text-text-primary`（`--color-text-primary`）、`text-text-secondary`（`--color-text-secondary`）、`text-text-muted`  | 在浅底上再次降低弱文字透明度；用占位符代替标签 |
| 主操作               | `bg-cta text-cta-foreground hover:bg-cta-hover`，由 `--color-cta` 系列决定                                           | 固定炭黑、固定绿色、硬编码白字                 |
| 强调、危险与状态     | `text-accent`、`bg-accent-muted`；实底用 `bg-accent text-accent-foreground`、`bg-error text-error-foreground` 等配对 | 用颜色作为唯一的成功、错误或选中提示           |
| 交互反馈             | 悬停 `bg-surface-hover`，按下或打开 `bg-surface-active`，键盘聚焦保留 `focus-visible` 轮廓                           | 用悬停代替选中，聚焦时改变边框宽度使内容跳动   |

**装饰的边界**：`.jade-rail` 使用 `--jade-rail-start` / `--jade-rail-end` 渐变；首页复用 `--jade-art`、`--jade-hero`、`--jade-blend` 与 `--jade-tint`。只对插画层调色，文字和交互控件保持清晰。表单、菜单、表格和浮层使用实色表面，不加渐变、毛玻璃、发光或纹理。阴影按控件、卡片、浮层使用 `shadow-soft`、`shadow-card`、`shadow-elevated`。动效尊重 `prefers-reduced-motion`。

检查对比度时取实际渲染的前景和背景，包括混色与悬停状态。普通文字至少 4.5:1，重要控件边界与焦点标识至少 3:1；已有更高的回归门槛不降低。解析不了 `rgb(var(...))` 时，检查计算样式，不把空值当颜色。

### 产品标志

应用内统一使用 [BrandMark](src/renderer/components/BrandMark.tsx)。默认 `mark` 直接显示 [FineBI Cloud 彩色双环](src/renderer/assets/jade-mark.svg)，保留原比例、透明底和两条色带之间的留白。不要裁成正方形、加白描边或用 CSS 遮罩改色。侧栏底板跟随主题；可选 `fold` 继续使用 `--color-brand-mark`。通用设置中并排展示两个标志，点击即切换；名称仅作无障碍标签，不显示文字、悬浮提示或下拉菜单。

修改 SVG 后运行 `uv run --with pillow --with cairosvg scripts/generate-brand-icons.py`。桌面图标使用独立圆角底板，macOS Dock 只改变底板色调，菜单栏使用单色 Template。检查 16、32、44 px 下的间隙，运行 [品牌资源测试](src/tests/brand-assets.test.ts)，同步提交 PNG、ICO、ICNS 及网页预览。

## 窗口与排版

**同一套紧凑布局，分别处理窗口控件和字体。** macOS 的红黄绿按钮在[左侧导航](src/renderer/components/sidebar/SidebarActivityRail.tsx)顶部，不再加全局顶栏。Windows / Linux 保留全局顶栏。页面自己的工具栏不随全局顶栏一起移除。标题留拖拽区域，按钮和输入区设 `titlebar-no-drag`。

| 工作台变量        | 基准值 | 适用场景                                           |
| ----------------- | -----: | -------------------------------------------------- |
| `--jade-gutter`   |   20px | 工作区左右留白，窄窗按模块收紧                     |
| `--jade-card-gap` |   16px | 分栏与卡片间距                                     |
| `--jade-toolbar`  |   56px | 工作区主工具栏，不是每一层子工具栏                 |
| `--jade-control`  |   36px | 常规输入和选择控件                                 |
| `--jade-row`      |   48px | 资源列表、自动化任务行；不套用到预览网格或算子表格 |
| `--jade-footer`   |   52px | 固定的编辑器分段页签栏                             |

同一水平线上的搜索栏与工具栏等高。实际数据列可以横滚；页面外壳不横滚。可收缩列用 `min-width: 0`，内容滚动区用 `min-height: 0`，长名称单行截断并提供查看全名的方式。分栏宽度不足时先收紧留白、折行工具或改为单列，不缩小整个窗口内容。

### macOS 字号

`[data-platform='darwin']` 下使用下表。非 Mac 使用组件已有回退值，例如表格正文 `font-size: var(--mac-body, 14px)`。禁止用根字号、`zoom` 或 `transform: scale()` 同时缩小控件和点击区域。

| 角色           | 变量            | macOS |
| -------------- | --------------- | ----: |
| 导航           | `--mac-rail`    |  11px |
| 表头、辅助信息 | `--mac-caption` |  12px |
| 正文、按钮     | `--mac-body`    |  13px |
| 区块标题       | `--mac-section` |  14px |
| 阅读、输入     | `--mac-reading` |  15px |
| 详情标题       | `--mac-title`   |  16px |
| 首页主标题     | `--mac-hero`    |  22px |

macOS 字重使用 400 / 500 / 600；强调和标题优先用 `--mac-emphasis`、`--mac-heading-weight`。数字列和页码使用等宽数字 `tabular-nums`，代码与表达式使用等宽字体。不得靠选中后加粗来区分当前行。

## 树形列表与分页

以下选中和分页规则适用于**原始表、结果表、自动化的主列表**。任务侧栏、普通下拉选项、表选择器和只读预览网格有各自的交互，不要套用全局选择器。上述三个列表和数据加工列表都不放前置复选框。

### 选中行跟随内容缩进

![浅色与深色下，普通表、工作簿、子表、结果表及自动化选中时的底色和括号位置](docs/images/ui/selection.png)

1. **底色与标记同时出现**。选中行背景用 `--jade-selected-row`，由强调色与表面色混合。悬停只影响未选中行。不要用贴列表左边的直线替代「【」。
2. **标记相对图标定位**。在包住图标与名称的行内布局容器上加 `.jade-row-label`。共享 `::before` 绝对定位，宽 7px、高 30px，向左偏移 12px，距图标外框 5px，且不拦截点击。子表缩进时标记一起移动，不插入文本字符或新增一列。
3. **位置不变**。选中不改 `padding`、字重、行高、边框占位或列宽。保留 `scrollbar-gutter: stable`，避免展开工作簿后因出现滚动条而挤动列。
4. **类型与选中分开**。多 Sheet 工作簿、合并表复用[叠页图标](src/renderer/components/data-view/excel-multi-sheet-icon.tsx)，可显示工作表数量或合并标签。未选中不加特殊整行底色；选中子表时不连带高亮父行。

[原始表](src/renderer/components/data-view/raw-table-tree.tsx)和[结果表](src/renderer/components/data-view/result-table-tree.tsx)用 `tr[aria-selected]`；[自动化](src/renderer/features/automation/ui/AutomationList.tsx)用 `.au-task[data-selected]`，名称容器保留 `au-name jade-row-label`。以下为表格名称列的最小结构，实际缩进仍由树层级决定：

```tsx
<tr aria-selected={selected}>
  <td className={indentClass}>
    <div className="jade-row-label flex min-w-0 items-center gap-3">
      {icon}
      <span className="truncate">{name}</span>
    </div>
  </td>
</tr>
```

### 分页对齐可见分组行的右端

![三个工作区的分组名称和数量在左，菜单与分页在右，各组独立切页](docs/images/ui/group-paging.png)

- **从左到右**：展开按钮、文件夹、组名、数量 → 弹性空白 → 分组菜单（如有）、上一页、页码、下一页。长组名优先截断，分页不收缩。不能紧跟在名称后面或挪到列表底部。
- **只给超量组显示**：复用 [GroupHeaderRow / GroupPager](src/renderer/components/data-view/group-ui.tsx)。`totalPages <= 1` 或没有翻页回调时不渲染。当前[原始表与结果表](src/renderer/components/data-view/data-pagination.tsx)每组 10 项，自动化每组 20 项，使用已有常量，不在样式或按钮里再写一份阈值。
- **每组独立**：先分组再分页，用稳定组键保存页码，`ungrouped` 也独立。翻页只更新目标组，保留其他组的页码、开合与选择。首尾禁用相应按钮。分组展开用 `aria-expanded`，分页控件有分组名称和本地化按钮标签，点击分页不切换折叠。
- **按可见宽度定位**：数据表滚动区 `.data-list-table-shell` 提供 `inline-size` 容器，`.group-header-content` 使用 `sticky`、`left: 12px` 与 `max-width: calc(100cqi - 24px)`；自动化 `.au-scroll` 内的 `.au-section > header` 使用 `left: 0` 与 `max-width: 100cqi`。不要按整张宽表或窗口宽度定位，否则窄窗横滚会遮住下一页。
- **右侧摘要保持挂载**：局部加载不替换整个列表与[摘要面板](src/renderer/components/data-view/table-inspector.tsx)。原始表选中项离开当前页时，摘要切换到该组新页第一张可用表；多 Sheet 工作簿收起保留最近子表。跨组请求乱序返回时，不覆盖其他组的内容。

**分清两种分页**：资源树底部只统计，组内翻的是对象；[GlassDataGridPreview](src/renderer/components/GlassDataGridPreview.tsx) 底部的 `grid-pager` 翻的是当前表的数据行，保留。不要把「移除列表底部分页」应用到只读预览。

## 控件与表单

优先从 [components/ui](src/renderer/components/ui/index.ts) 导入基础控件，用 `cn()` 合并样式。已有业务控件继续复用；新控件不复制整串 Tailwind 类，不把业务数据或 IPC 放入基础层。下表中的样式助手来自 [pill-styles.ts](src/renderer/components/ui/pill-styles.ts)。

| 场景       | 组件与用法                                                                                                                                                                                                                                                            |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 操作按钮   | `Button` 支持 `primary`、`secondary`、`ghost`、`danger`、`danger-outline`。需要样式类时用 `pillPrimaryClass`、`pillSecondaryClass`、`pillGhostClass`、`pillAccentClass`、`pillDangerClass`。主次分明，运行中显示忙碌并阻止重复提交。                                  |
| 图标和提示 | 使用 `lucide-react` 与 `roundIconButtonClass`。提供本地化可访问名称，悬停和键盘聚焦时可读提示，复用 `darkPillTooltipClass`。分组菜单跟随现有组件，不用字符拼图标。                                                                                                    |
| 输入与菜单 | `Input`、`Select`、`DropdownMenu` 保留圆角边界、错误态、键盘导航与弹层定位。菜单在滚动容器外显示，不能被表格裁切。                                                                                                                                                    |
| 分段与多选 | 2–3 个短互斥值可用分段控件；实体、长文案、频率、逐行选择或 4 项以上的表单选项用下拉框。少量星期可多选切换；多字段用 [GlassOptionMultiSelect](src/renderer/components/workflow-forms/shared/GlassOptionMultiSelect.tsx) 和现有溢出标签。这个数量限制不适用于页面导航。 |
| 开关与状态 | `Switch` 的按钮轨道与说明文字分开，滑块位移只计算一次，不叠加 `translate` 和 `transform`。用 `Badge` 配合状态文字；可恢复问题使用 `InlineBanner` 或所在模块的错误区。                                                                                                 |
| 弹窗       | `Dialog` 默认 `rounded-[20px]`，`DialogHeader`、`DialogBody`、`DialogFooter` 分区。`pillFooterClass` 右对齐，取消在前、主操作在后，不做各占一半的贴边按钮。保留焦点管理、Esc、忙碌防误关和未保存确认。                                                                |

**配置表单**：滚动区域用 `.ui-config-flush`，分组用 `.ui-group`、`configCardClass` 或 `SettingsSection`，标题用 `configSectionTitleClass`。`.ui-form-row` 或 `SettingsItemRow` 对齐标签与控件。用间距分区，不给每行加横线，不用全高竖线切割工具栏。只有需要列对齐的数据表与[算子参数网格](src/renderer/components/workflow-forms/shared/form-grid.css)保留必要的行列边界。空状态给出简短结论和至多一个主操作。

**编辑器底栏**：内容区独立滚动，底栏保持可见。表编辑器、项目内容和脚本工作台复用 [bottomTabBarClass、bottomTabListClass、bottomTabTriggerClass](src/renderer/components/data-view/data-view-styles.ts) 与 `.dw-bottom-tabs`。分段容器内的页签高 32px，选中项用表面色、强调文字和轻阴影。保留 `tablist`、`tab`、`aria-selected` 及键盘焦点。保存、试运行、导出是动作，不是页签。

### 选表菜单

普通字段复用 [TableTreeSelect](src/renderer/components/data-view/table-tree-select.tsx) 的单类型入口；自动化「表更新后执行」用同一浮层，顶部用「原始表 / 结果表」分段切换，搜索互不覆盖。仅叶子可选，按类型和表 ID 进入原关联配置，不能仅按表名或 ID 区分。

自动化的脚本输出、云同步本地端、数据预览和 AI 加工输入都复用对应的原始表或结果表树，保留分组及工作簿层级，不把表名拼成平铺选项。新建和持续同步入口置于树上方，不作为表 ID 保存。

浮层 16px 圆角，内置胶囊搜索框。行高 32px、圆角 10px，分组数量用胶囊。去掉直角框和树状连线。单选行使用主题底色、随缩进的「【」和右侧对勾，悬停不等同选中。

## 工作区约定

### 任务与对话

- 左侧任务列表的展开与搜索在「新建任务」上方。侧栏用圆角高亮，不用数据树的括号。首页入口沿用 `ListTodo`、`Clock3`、`Layers`。
- [对话标题栏](src/renderer/components/chat/ChatHeader.tsx)紧凑居中。标题同行只用一个随开合状态换图标的按钮控制右侧上下文，更新 `aria-expanded` 和提示，不加省略号、文字按钮或开关。左侧任务列表和右侧上下文互不联动。
- 消息流与输入区对齐。用户消息右对齐浅底，助手回复按正文排版。输入区的项目入口只负责选择当前项目，不放项目配置；权限和模型选择保持独立。

### 数据与云空间

保持「原始表 / 结果表 / 数据加工 / 云空间」四个入口。列表中先看摘要，再进入详情；从编辑器返回时保留原来的列表位置与选择。涉及云端时明确取数方向、操作对象和写入位置，不能把本地文件、云端表与网盘文件混为一个选择器。

- **导入**：新建原始表按「选择来源 → 构建方式 → 选择与配置」组织。选文件后路径单行显示；宽表推断允许滚动，字段名、类型与样例值保持对齐。
- **表详情**：[原始表](src/renderer/components/data-view/raw-table-editor-workbench.tsx)、[多文件来源](src/renderer/components/data-view/raw-source-detail.tsx)和[结果表](src/renderer/components/data-view/result-tables/ResultTableEditor.tsx)保持底部「配置 / 数据 / 自动化」。数据页只读预览，不加搜索、筛选、列管理或行编辑工具条。
- **分析空间**：左侧项目树，右侧内容区底部切换「分析表 / 网盘文件」，列表使用正常行高。区分从云端同步表到本地、将结果写入网盘 CSV，以及云端按需读取已关联本地表这三种操作。

### 数据加工

- 返回列表、流程名、保存与运行放在顶栏，返回用幽灵按钮，不加贴边竖线。算子搜索与画布工具栏等高。节点只显示名称和类型；用低对比点阵和连线衬托内容，选中节点与连线跟随强调色。
- 保留「可视化配置 / 结构化表达式 / 数据 / 日志」。计算字段按行显示字段操作、目标字段、计算公式，允许添加多行，不重复放置计算表达式区。复杂映射、筛选、聚合复用 `FormGrid`，错误定位到对应字段。
- 选中算子后的底部面板把「可视化配置 / 结构化表达式 / 数据 / 日志」放在底部页签栏；数据页右侧放总行数、每页条数与翻页。顶部只放算子名称、输入 → 输出与列数、更新时间、预览到此步骤和放大预览。[数据页](src/renderer/components/data-view/data-pipelines/workflow/WorkflowUi.tsx)用圆角卡片表格、隔行底色和字段类型符号，不画密集网格线；当前算子产出的列（如计算字段的目标字段）用主题色表头和浅色底突出。
- 自定义处理按「描述规则 → 生成 → 确认结果」组织，提供版本记录。生成失败在日志中保留原因与重试入口，不清空输入。AI 生成弹窗沿用 `Dialog` 和右对齐底栏。

### 自动化与设置

- [自动化列表](src/renderer/features/automation/ui/AutomationList.tsx)保留分组与独立分页。任务开关、立即运行、菜单和选中行是独立操作，不能因点击开关误入编辑器。
- [自动化编辑器](src/renderer/features/automation/ui/AutomationEditor.tsx)底部「配置 / 日志」分开将来如何执行和过去实际执行的记录。项目、触发条件与动作链分区。云端资源加载错误去重合并，复用 `automation-cloud-error-pill` 和重试按钮，不在多个字段下重复报错。切换页面要保护未保存配置。
- [编辑脚本](src/renderer/components/scripts/script-package-workbench.tsx)以「描述规则 → 生成脚本 → 确认结果」为主线。规则输入区可展开，不提供插入示例；版本、语言、模型横排。右侧脚本包与版本记录可收起，窄窗移到下方。确认页试运行结果直接展示输出表格，不提供数据与日志切换。「查看日志」紧跟「查看脚本」，默认收起，点击在表格上方展开。版本说明、试运行结果与具体版本绑定。切换历史记录不自动执行脚本。
- 「设置」按使用目的分组：应用偏好（通用、快捷键）、助理能力（模型配置、记忆、技能）、连接与访问（云空间、MCP 连接器、远程控制）、配置与数据（配置、数据）、安全与诊断（沙盒、日志与诊断）。首次打开进入「通用」，再次打开恢复本机上次访问的页面；从其他功能指定页面时优先直达。
- 「配置与数据」下的[配置](src/renderer/components/settings/SettingsMigration.tsx)只展示完整迁移的导入、导出、切换三个入口，预览和确认放入操作弹窗。[数据](src/renderer/components/settings/SettingsData.tsx)在「数据存储位置」下显示当前资料库的 DuckDB 文件路径，同行右侧放「打开所在文件夹」按钮。
- 设置页铺满可用空间，右侧不重复左侧导航标题，窄窗改为单列。模型与推理区域左侧选模型，右侧放「自定义模型」；MCP 输入框与类型选择器两端对齐。[云空间设置](src/renderer/components/settings/SettingsCloudSpace.tsx)将分析空间与云数据源作为并列连接。后台环境准备显示进度与结果，不弹阻塞式安装窗口。

## 验收清单

按改动范围选择下列场景。公共样式变更要跨工作区检查，不能只看组件预览。截图使用隔离示例数据，不包含账号、密钥或真实路径。

- [ ] **主题与语言**：五色系分别检查浅色、深色与跟随系统。切换系统明暗并重启，确认导航、插画、文字、按钮、选中底色和弹层同步变化。中英文各看一次长标题、空状态、报错和禁用态。
- [ ] **窗口**：在 1440 × 900 和 1070 × 760 检查 macOS 与非 Mac 布局；自动化再试 800px 宽。检查拖拽、窗口按钮、焦点、Esc、横滚和固定底栏。模拟布局不能替代原生窗口测试。
- [ ] **选中**：依次选择普通表、工作簿、子表、合并表、结果表和自动化。指针移开后比较同一行选中前后图标与文字的 `getBoundingClientRect()`，位置、列宽和字重不变；只给选中行加底色和括号。
- [ ] **分页**：表分组分别准备 10、11、12 项，自动化准备 20、21、22 项，包含未分组。恰好一页不显示按钮；连续切换两个超量组，检查页码独立、折叠状态、摘要宽度和内容，模拟请求乱序。横滚到两端仍能点击下一页，底部不出现第二套页码。
- [ ] **编辑器**：从列表进入再返回；滚动长内容、切换页签、运行后查看日志，确认底栏可见、未保存配置受保护。只读预览有多页时能正常翻行。

### 本地检查

在仓库根目录安装好项目依赖后运行。样式测试检查主题变量与文档约定；树形列表、数据请求和自动化测试覆盖交互逻辑。实际像素、遮挡和原生窗口行为仍需在 Electron 中确认。

```sh
npx prettier --check AGENTS.md UI_STYLE_GUIDE.md
node scripts/run-vitest-with-electron.js run tests/renderer/crisp-contrast-design-system.test.ts tests/renderer/table-tree-views.test.tsx tests/renderer/data-view-hooks.test.tsx src/renderer/features/automation/ui/automation-smoke.test.tsx
```
