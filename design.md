# Desktop workspace · 桌面工作台

[English walkthrough](readme.md) · [中文操作示例](README_zh.md) · [UI implementation guide](UI_STYLE_GUIDE.md)

![Workspace map](docs/images/guide/en/workspace.svg)

## Product architecture · 产品架构

![Cloud connections, the desktop workbench and local files](docs/images/guide/en/product-architecture.svg)

[中文架构图](docs/images/guide/zh/product-architecture.svg) · [Chinese guide](README_zh.md) · [English guide](readme.md)

The central design question is **who initiates the transfer, and what changes?** Keep the two connections visible as peers in [Cloud Space settings](src/renderer/components/settings/SettingsCloudSpace.tsx). Show the connection status and the selected project or table before a transfer.

- **Desktop pulls a table.** In Analysis Space, the user selects a base or analysis table. A [sync action](src/main/automation/cloud-sync-action.ts) updates a local raw table. Preview and local processing do not change the source.
- **Desktop delivers a result.** A second action writes the result table to a drive CSV, not to the source table. Show the file and [write mode](src/renderer/components/settings/schedule/cloud-sync-editor.tsx) together: creating a file for repeated replacement, replacing an existing file and appending rows have different consequences.
- **Cloud requests data.** [Cloud Data Source](src/main/features/cloud-datasource/referenced-source.ts) serves linked raw or result tables while connected. Table selection and request logs belong to this connection, not to the project folder picker.

## Where work lives

| Surface     | Primary object                                       | What stays in view                                                                                                     |
| ----------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Tasks       | A conversation in a project                          | The task list and the context panel open independently. The composer shows the current project, permissions and model. |
| Automations | A saved trigger and its actions                      | **Configure** defines future runs. **Logs** shows what actually ran and links to artifacts.                            |
| Data        | Raw tables, result tables, pipelines and Cloud Space | Inspect a selection before opening it. On long grouped lists, paging one group does not change the page of another.    |
| Settings    | The user's environment                               | Model sets, connections, privacy, appearance and shortcuts belong here, not in the task composer.                      |

![Project, conversation and context](docs/images/guide/en/brief.png)

## Follow an object, not a wizard

A project folder and a raw table serve different purposes. A task works within a project. A raw table describes how to read a source. The pipeline defines transformations; its result is a table, not a chat attachment. An automation can run that same pipeline without asking a model to regenerate it. An exported CSV is a snapshot, not a live view.

![Desktop execution paths](docs/images/guide/en/architecture.svg)

### Lists and editors

- Keep names, status and the selected object's summary visible together. Use the list for orientation, the inspector for a quick check and the editor for changes.
- Raw and result table editors separate **Configuration**, **Data** and **Automation** at the bottom. **Data** is read-only. Fix the source or the rule, then refresh or rerun. Use result lineage to find the upstream pipeline.
- In the pipeline editor, keep the operator library at left, the graph above and the selected node's configuration, preview or logs below. A node label should explain its purpose; the type explains the operation. A preview is not proof of a committed write.
- In an automation, keep trigger conditions beside actions. Confirm the input policy, execution mode and failure behavior before enabling it. A successful manual test does not verify that a future timed run fired.

![A selected aggregation node in dark mode](docs/images/guide/en/darknode.png)

## Visual system

The jade mark and landscape give the rail and welcome area their identity. Keep illustrations outside dense tables and editing surfaces. Use solid, high-contrast surfaces with quiet borders. Do not bring back frosted glass or encode status by color alone.

- [Shared layout](src/renderer/styles/jade.css): 20 px gutters, 16 px card gaps, 56 px toolbars, 36 px controls and 48 px workspace rows. These are workspace defaults, not a prescription for every spreadsheet cell.
- [Platform type](src/renderer/styles/mac-typography.css): macOS places window controls in the rail instead of adding a global title bar. Keep native type differences without scaling the entire layout.
- [Color tokens](src/renderer/styles/globals.css): use semantic variables for light, dark and system modes. Mint is the default, not a fixed component color. Check Lake, Lavender, Orange and Rose as well.
- [Bottom tabs](src/renderer/styles/bottom-tabs.css): keep view switching separate from save/run actions and preserve it as the content scrolls.

## Maintaining the walkthroughs

The two READMEs use separate [English](docs/images/guide/en/) and [Chinese](docs/images/guide/zh/) assets. Edit `workspace.svg` (navigation), `product-architecture.svg` (cloud and desktop interactions) and `architecture.svg` (desktop internals) directly in both languages. The landscape header is an illustration; the PNGs in those folders are captures of the running app, not mockups. The social card combines the English header with the pipeline and automation captures.

1. Use clean profiles, the matching interface language and the matching [sample files](docs/examples/). Capture a desktop window at 1440 × 900; allow 1440 × 1040 for the weekly schedule. Do not expose personal folders, keys, account details or past conversations.
2. Import the original CSV, apply the localized script, and save and run. Confirm 56 → 8 and export the original table. Capture the initial preview **before** modifying the source.
3. Save the Monday schedule, change the first refund from 0 to 20 in a working copy, run now and refresh the result. Check the log and compare the second export with the reference. Disable the test schedule.
4. For the optional task, supply the verified figures directly. The reference session used Qwen3 0.6B via a local compatibility endpoint. Wording can vary. Check the amounts, locale, task title and visible paths before sharing.
5. Verify all image and sample links in both READMEs. Do not substitute a translated caption for an actual localized capture.
