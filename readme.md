[Download installers](https://github.com/tyro668/sophron-cowork-desktop/releases/latest) · [简体中文](README_zh.md) · [What you can do](#what-you-can-do) · [Product architecture](#product-architecture) · [Try the example](#weekly-store-sales) · [How it works](#how-it-works) · [Run from source](#run-from-source)

# sophron cowork

![sophron cowork: cloud data, local files and AI in one desktop workspace](docs/images/guide/en/workspace.svg)

**sophron cowork is an open-source desktop AI assistant that connects cloud data with local files.** Say your sales team keeps orders in FineBI Cloud and finance sends refunds in Excel. Join the two sources by order ID, calculate net sales by store on your desktop, write the ranking to the team drive and ask the assistant to draft a brief using the figures you checked.

## What you can do

- **Bring cloud tables onto your desktop.** In **Data → Cloud Space → Analysis Space**, browse authorized projects, preview a base or analysis table and import it as a local raw table. An automation can keep that table up to date.
- **Combine and check data.** Import Excel, CSV or TSV files individually or by folder. Join cloud and local data on the visual canvas, remove duplicates, calculate fields and check row counts at each step. Reuse the same rules in a jflow script.
- **Deliver results to your team.** Schedule a cloud sync, run a saved pipeline and write the result to a drive CSV. Check each step in the run log. If a cloud service needs to request data on demand, use **Cloud Data Source** to make selected local tables available.
- **Work with an AI assistant.** Attach files or images, investigate discrepancies and draft documents or slides. Reuse Skills, connect tools through MCP and enable memory for project context. Choose a local Ollama model or configure a model provider.
- **Start a task from chat.** Set up Remote Control and authorize a channel such as Feishu, DingTalk or WeCom. Remote tasks and scheduled automations run on the desktop, so leave the computer and app running.

## Product architecture

![Cloud tables and local files feed raw tables. Desktop pipelines produce result tables for the cloud drive or local export. Cloud Data Source serves selected tables on request. The assistant works with project files.](docs/images/guide/en/product-architecture.svg)

**Cloud Space has two connections. Choose based on who initiates the request.** Configure them separately in **Settings → Cloud Space**:

- **Analysis Space: the desktop reads or writes.** Sign in or enter a service URL and API key. On a compatible deployment such as FineBI Cloud, your permissions determine which projects you can browse and which files you can write. In Automations, **Cloud sync** offers two directions: **Sync cloud table to raw table** and **Write result table to drive file**. The latter writes a CSV on the drive. **It does not edit the source analysis table.**
- **Cloud Data Source: the cloud requests rows.** Import the service's `config.yaml`. Under **Data → Cloud Space → Cloud Data Source**, add a group and link the local raw or result tables you want to share. The desktop responds to requests while connected. Link only approved tables and review requests in **Run log**.

For a leaderboard that should show only the latest figures, choose **Create, then keep replacing** on the first run. **Append rows** keeps previous entries, so include the reporting period and check for duplicates before rerunning. Your cloud platform handles dashboard and report publishing.

## Weekly store sales

This walkthrough uses a single CSV so you can reproduce the ranking without a cloud account. The pipeline and automation run without a model. Only the final writing task needs one.

![A five-node pipeline with the sorted store totals visible under the canvas](docs/images/guide/en/flow.png)

Willow Tea has eight stores. Every Monday, the manager gets a CSV with one row per store per day. Who led last week after refunds? Would a late refund change the answer?

[Get the sample CSV](docs/examples/en/sales.csv) · [Open the pipeline script](docs/examples/en/weekly.jflow) · [Compare both exports](docs/examples/en/)

The sample covers December 7–13, 2026. All names and figures are fictional. Save a **working copy** of `sales.csv` in an empty folder. Keep the original for comparison. Use a trusted desktop build or [start the app from source](#run-from-source). If your interface is in Chinese, select **设置 → 通用 → 语言 → English**.

### 1. Set up the project

In **Tasks → New project**, name the project `Willow Tea`, select **Add folder** and choose the folder containing your copy. The folder gives tasks a working directory. Adding it does **not** import the CSV into Data.

![First launch with the New project button and working folder selector](docs/images/guide/en/start.png)

<details>
<summary>Check the project name and folder before creating it</summary>

![Creating Willow Tea with a single local source folder](docs/images/guide/en/project.png)

</details>

### 2. Import the daily figures

Open **Data → Raw tables → Add raw table**. Choose **Excel / CSV file** and open `sales.csv`. Keep the table name `sales` so the script can find it. Check that **Date** is a date, **Store** is text, and **Orders**, **Gross** and **Refunds** are integers. Then select **Create table**.

![Field inference for the five CSV columns, with the first two records](docs/images/guide/en/schema.png)

<details>
<summary>Check the import: 56 rows, 5 columns</summary>

Select the table to see its source, size and fields on the right. **View data** opens a read-only preview. If the header appears as a record, revisit the header setting before proceeding.

![The raw table inspector confirms 56 rows and 5 columns](docs/images/guide/en/tables.png)

</details>

### 3. Build the ranking

1. Choose **Data pipelines → New pipeline**. Name it `Weekly store sales`.
2. Select **Import DSL** on the empty canvas (also available under **More**). Paste the full contents of [weekly.jflow](docs/examples/en/weekly.jflow) and select **Apply DSL**. The script needs exactly one raw table named `sales`.
3. Select **Save and run**. Click **Rank by net → Data** to see the preview shown at the start of the walkthrough.

The five nodes read the table, calculate `Net = Gross − Refunds` for each row, sum the four numeric fields by store, sort by descending net sales and write `Store leaderboard`. The script uses **replace**, not append. Reuse the saved pipeline for subsequent runs.

<details>
<summary>See the script, the grouping rules in dark mode and the run details</summary>

![Pasting the labeled jflow steps into Import DSL](docs/images/guide/en/script.png)

![Store totals groups by Store and sums Orders, Gross, Refunds and Net](docs/images/guide/en/darknode.png)

Back in the pipeline list, the inspector shows where the row count changes. **Store totals** takes 56 daily rows down to eight stores. Sorting should not remove any rows.

![Run details showing 56 inputs and 8 outputs](docs/images/guide/en/pipelines.png)

</details>

### 4. Check the result before scheduling it

Open **Data → Result tables → Store leaderboard**. **Configuration** traces the result back to `sales` through `Weekly store sales`. Switch to **Data** to check the numbers.

![Raw table, pipeline and result linked in the Data lineage panel](docs/images/guide/en/config.png)

Riverside leads by just **10**: 4,350 gross minus 200 in refunds gives 4,150. Old Town has 4,140. Museum took in the most before refunds, but its 780 in refunds put it third.

<details>
<summary>Check all eight rows against the first export</summary>

![First run with Riverside ahead of Old Town](docs/images/guide/en/output.png)

The [first CSV export](docs/examples/en/leaderboard.csv) totals **1,643 orders** and **28,945 net sales**. Export a copy now if you want to keep this version.

</details>

### 5. Reuse the pipeline every Monday

Go to **Automations → New automation**. Select the Willow Tea project and configure `Monday sales refresh`:

- **Scheduled trigger:** recurring, weekly, Monday at 09:00.
- **Add action → Data processing → Reuse data pipeline:** choose `Weekly store sales`.
- **Local file inputs:** refresh before running and stop on failure. Use **Formal run**, then save.

![A Monday 09:00 trigger paired with the saved pipeline and local input refresh](docs/images/guide/en/weekly.png)

Keep the desktop app running and the source file accessible when the job is due. This example ranks **everything in the file**. Replace its contents with the next week's rows at the same path; the schedule does not filter dates or fetch a new file for you.

### 6. Prove the refresh worked

In your working CSV, change only **Refunds** on the first data row (`2026-12-07,Riverside,27,520,0`) from `0` to `20`. Save it in place. Click **Run now**, then open **Logs → View artifacts**. Open the result and refresh the preview if it was already open.

![A successful manual run with one result table and no delivery action](docs/images/guide/en/logs.png)

**Old Town now leads with 4,140.** Riverside falls to 4,130. The table should still have eight rows, not sixteen. A successful run with unchanged numbers is a reason to check the source path and the input refresh setting.

![Updated leaderboard showing Old Town first and Riverside second](docs/images/guide/en/corrected.png)

<details>
<summary>Export the corrected table</summary>

Choose **More → Export → CSV file** or **Excel file (2013)**. Compare with [corrected.csv](docs/examples/en/corrected.csv): refunds total 1,785 and net sales total 28,925. The automation updated the table; exporting a file is a separate step.

![Export options in the result table editor](docs/images/guide/en/export.png)

</details>

The screenshots show a **manual test of a saved weekly schedule**, not an unattended run. Disable the automation when you finish experimenting.

### 7. Draft the manager's note (optional)

In **Settings → Model Settings**, configure your provider or local model, test the connection and save. Start a **New task** in Willow Tea. Give the assistant only the checked figures:

> After a refund correction, Old Town has 4,140 in net sales, 10 ahead of Riverside at 4,130. Write one sentence for the store managers using these figures. No tools.

![A local Qwen model drafts a note from the supplied totals, with project and context panels visible](docs/images/guide/en/brief.png)

The model wrote the sentence; it did not calculate the totals or send the note. Check the wording against the result table. The task list on the left and the context panel on the right collapse independently.

<details>
<summary>Change language, appearance and tools</summary>

**Settings → General** controls language, light/dark/system appearance and five accent colors. The walkthrough uses English and Mint in the Linux Electron app. The window controls and title bar differ on macOS.

![General settings with English selected, theme options and five color schemes](docs/images/guide/en/appearance.png)

</details>

## How it works

![Desktop architecture: agent sessions and pipeline execution, SQLite metadata, DuckDB tables and separately configured connections](docs/images/guide/en/architecture.svg)

- The React workspace calls the main process through the [Electron preload bridge](src/preload/index.ts). [Sessions](src/main/session/session-manager.ts) coordinate conversations and tool permissions.
- The visual editor and [jflow](src/shared/jflow/) describe data operations. [Data commands](src/main/data/data-command-service.ts) and [automation actions](src/main/automation/default-actions.ts) can run the saved pipeline. [DuckDB](src/main/data/store/data-store-context.ts) handles local tables and queries; SQLite stores metadata and application records.
- The [Cloud sync action](src/main/automation/cloud-sync-action.ts) uses the [Analysis Space service](src/main/data/analysis-space-command-service.ts) to download table snapshots or write drive CSVs. [Cloud Data Source](src/main/core/cloud-datasource/referenced-source.ts) reads linked local tables without requiring a drive export.
- **Local execution does not guarantee offline use.** Model requests may include prompts, file contents or tool results. Accounts, updates, cloud transfers, remote channels and MCP tools can contact other services. Use a narrow working folder, review permissions and back up files before allowing writes. Optional WSL2 or Lima isolation applies to supported commands, not the whole app.

## Run from source

Use Node.js **22.22.1 or later** (see [.nvmrc](.nvmrc)), npm and native build tools for your platform. From the repository root:

```sh
npm install
npm run dev
```

Installation prepares Electron and native modules. Development startup prepares the Node runtime, agent bundles and MCP tools. Use `npm run dev:with-python` if your document workflow needs the bundled Python environment.

### Run without the desktop

**Sophorn Core** provides shared session, data and automation services. **Sophorn Desktop** hosts Core in the Electron main process and owns native interactions. **Sophorn CLI** starts a standalone Node.js engine with a separate profile (`SOPHORN_HOME`, default `~/.sophorn`). It does not open the desktop database. Use a private local directory, not a project folder or shared drive.

After installing dependencies, run `npm run build:cli`, then `node dist-sophorn/cli.mjs --help`. Try `node dist-sophorn/cli.mjs project list`. Run `npm run test:core` to check the boundary and built executables. See the [local protocol](src/shared/contracts/sophorn.ts) and [development guide (Chinese)](docs/development/sophorn.md).

### Connect to Analysis Space (optional)

Any service implementing the protocol below can handle sign-in and sync. Before launch, set `SOPHRON_ANALYSIS_ORIGIN=https://data.example.com` to the HTTPS origin of your service, without an API path. Local development also accepts `http://127.0.0.1:PORT`. Fully quit and reopen the app, check the address in the sidebar account menu, sign in, then open **Data → Cloud Space → Analysis Space**. An independently connected API key takes precedence. Disconnect it first to sync with the signed-in account.

Sessions are isolated by origin. Unset the variable and restart to return to the built-in account. Analysis Space authorizes data access only. The service does not need to supply models or AI credits; configure a model separately in Settings.

#### Service integration: sign-in and result table sync

Paths below are relative to the configured origin. Apart from browser redirects, endpoints use JSON and return `{"success":true,"data":…}` on success. The client uses `clientId=sophorn-desktop` and `scope=profile read write`.

1. **Authorize**: the browser opens `GET /api/desktop/auth/authorize` with `clientId`, `scope`, `state`, `redirectUri`, `codeChallenge` and `codeChallengeMethod=S256`. Redirect to `http://127.0.0.1:<dynamic-port>/callback` with a single-use `code` and the original `state`.
2. **Exchange**: `POST /api/desktop/auth/token` accepts `grantType=authorization_code`, `clientId`, `code`, `redirectUri` and `codeVerifier`. Verify PKCE and return `accessToken` and `user.userId` in `data`, optionally with `expiresIn` (seconds) and `refreshToken`. Refresh requests use the same endpoint with `grantType=refresh_token`, `clientId` and `refreshToken`.
3. **Verify identity**: `GET /api/desktop/auth/me` returns the same `user.userId` and the exact scopes above. If present, `clientId` must also match. This request, data requests and `POST /api/desktop/auth/logout` use `Authorization: Bearer <accessToken>`.
4. **Sync**: under `/api/personal/analysis/v1`, `GET /spaces` lists spaces and `GET /spaces/{spaceId}/projects` lists projects. `POST /spaces/{spaceId}/projects/{projectId}/drive/files/sync` accepts `outputId`, `csvContent` and `expectedVersion`. Creates use `fileName` and version `0`; updates use `fileId` and the current version. Return `fileId`, `fileName` and `version`. Deduplicate creates by `outputId` and reject writes on version conflicts.

Before updating a file, the client calls `GET /spaces/{spaceId}/projects/{projectId}/drive/files/{fileId}` to check its type, write access and version. A writable CSV must report `fileType: "csv"`, `writable: true` and an integer `version`. For append, `GET …/download` under the file path also returns a `downloadUrl` so the client can merge the existing content.

See the [Analysis Space client](src/main/data/personal-analysis-client.ts) for additional endpoints and fields, and the [integration tests](tests/analysis-desktop-auth.test.ts) for sign-in and sync against two independent services.

## Installation and releases

For a first install or a build without online updates (including v10.1.0), use **Download installers** above to install a release with update support. For manual downloads, compare the SHA-256 digest with `SHA256SUMS.txt` from the same release.

Official builds with online updates check GitHub Releases at startup and every six hours. **Update** appears above **Settings** only for a newer stable release with a matching installer.

- **Running v10.1.1**: Choose **Download update** to download and verify the installer. Save your work before opening it. Use the setup wizard on Windows or the system package installer for DEB. On macOS, quit the app and drag the new version into Applications. For AppImage, select **Install and restart**.
- **One-click updates (development builds after v10.1.1)**: Save your work and select **Update** once. The app downloads and verifies the package in the background, then attempts to install it and restart. If it detects unsaved work or active tasks, installation pauses. Finish your work and select **Update** again to reuse the verified download. Approve any system permission prompts yourself. If automatic installation is unavailable, use the downloaded installer manually.

- **macOS 13.5+**: choose `mac-arm64.dmg` for Apple Silicon or `mac-x64.dmg` for Intel. Open the image and drag the app into Applications. The app is ad-hoc signed, not notarized. macOS may block the first launch.
- **Windows x64**: run `win-x64.exe` and follow the wizard. The installer is unsigned; Windows may show an unknown publisher warning.
- **Linux x64**: on Debian or Ubuntu, run `sudo apt install ./filename.deb`. Alternatively, make the `.AppImage` executable and run it. AppImage normally requires FUSE 2. The bundled Node runtime requires glibc 2.28+ and libatomic.

**Maintainers**: use Actions → Desktop installers → Run workflow for a dry run without publishing. Commit the new version in `package.json` and `package-lock.json`, then push a matching `vX.Y.Z` tag. The [workflow](.github/workflows/desktop.yml) publishes all five files and the checksum manifest in one GitHub Release only after all four native builds and GUI launch checks pass. Never move a published tag.

See [design notes](design.md) and the [UI guide](UI_STYLE_GUIDE.md) before changing the workspace.

[MIT license](LICENSE). Model providers and connected services may charge separately.
