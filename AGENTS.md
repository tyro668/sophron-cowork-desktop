# 项目开发约定

## 可读性

- 按职责组织模块和函数，让读者能从入口顺着主流程读下去。把复杂分支提取为含义明确的函数。
- 函数名说明动作和对象，如 `loadSession`、`saveWorkflow`。判断函数用 `is`、`has` 或 `can` 开头，同一概念沿用同一术语。
- 注释可以用中文。只在需要解释设计原因、约束或边界条件时写注释。

## 国际化

- 除必要注释外，源码中不直接写中文。中文文案写入 [zh.json](src/shared/i18n/locales/zh.json)，并在 [en.json](src/shared/i18n/locales/en.json) 中维护相同的键。前后端均通过翻译键获取文案。

## 后端变更

- 当前后端修改无需向后兼容。变更接口或数据格式时，同步更新当前调用方和相关测试，省去仅为旧版本服务的别名、适配层和回退分支。

## 项目边界

- 跨进程类型放在 `src/shared/contracts/`。共享层保持独立，主进程和 preload 不依赖渲染层，渲染层通过 `electronAPI` 调用主进程。
- 主进程的 IPC 请求处理器统一通过 `handleIpc()` 注册，每个通道都在 `IPC_INPUT_SCHEMAS` 中声明入参。

## UI 开发规范

- 修改或新增渲染层界面时必须遵循 [UI 样式指南](UI_STYLE_GUIDE.md)，确保整体视觉风格一致、对比清晰、简洁克制。
- **中性灰画布与纯白卡片**：浅色模式以中性灰画布（`#F4F5F7`）托举纯白圆角卡片、面板、弹窗与浮层（`#FFFFFF`），配清晰 `1px` 边框与柔和阴影；深色模式对应冷深灰层次（`#0D0F13` / `#12151B` / `#1B1F28`）。禁止渐变背景、毛玻璃、发光特效与嵌套卡片；所有颜色必须使用语义 Token，严禁硬编码色值。
- **高对比度文字与交互态**：主文字使用炭黑（`text-text-primary`），次文字使用中性深灰（`text-text-secondary`，neutral-600+ 级别），弱文字与占位保持清晰可读（`text-text-muted`）；**严禁在灰底上放置浅灰低对比度文字**。
- **圆角控件、弹窗与图标约定**：模态弹窗统一 `20px` 圆角（`Dialog` 默认 `rounded-[20px]`）；按钮统一胶囊形（`rounded-full`），主 CTA 采用炭黑实底（`bg-cta text-cta-foreground`，深色模式自动反转）；弹窗底栏统一右对齐胶囊按钮组（`DialogFooter` / `pillFooterClass`，**严禁** 50/50 均分贴边直角底栏）；卡片、输入框、下拉菜单、页签与代码补全浮层均采用圆角纯白表面，悬停提示统一使用深色胶囊 Tooltip（`darkPillTooltipClass`）；所有「更多」菜单触发图标统一使用竖向 `⋮`（`MoreVertical`）。公共胶囊/卡片样式优先复用 `src/renderer/components/ui/pill-styles.ts`（`pillPrimaryClass`、`pillSecondaryClass`、`pillGhostClass`、`pillAccentClass`、`pillDangerClass`、`roundIconButtonClass`、`pillFooterClass`、`darkPillTooltipClass`、`configCardClass`、`configSectionTitleClass`）。
- **去网格噪点与对齐约束**：配置表单与代码/SQL 配置面板采用中性画布上的纯白圆角卡片，**严禁**在配置属性行之间添加逐行横分隔线；工具栏与顶栏按钮使用独立胶囊加间距，相邻分栏的工具栏/搜索栏保持等高对齐（如 `h-11`），**严禁**全高贴边竖线切分单元（`h-full border-l`）；列表与侧栏选中行采用圆角浅底高亮（`bg-accent-muted text-accent`），**严禁**在选中行左侧放置强调竖条。
- **强调色系与专项规则**：全局底色与边框保持高对比度中性灰，仅强调色系通过 `data-accent-theme` 运行时切换（新安装默认 `mint` 薄荷绿，可选 `lake`、`lavender`、`orange`、`rose`）；自动化云端资源加载报错收敛为顶栏标题紧后的紧凑去重红底胶囊（带重试）；数据加工编辑器使用圆角工具栏、纯白圆角浮层、「返回加工列表」幽灵胶囊按钮（无右侧竖分隔线）与留白舒朗的 AI 生成弹窗。
