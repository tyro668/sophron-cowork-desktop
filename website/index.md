---
layout: home

hero:
  name: sophron cowork
  text: Local Data Agent Desktop App
  tagline: Process local files, spreadsheets, reports, and datasets with a sandboxed AI agent for Windows & macOS.
  image:
    src: /logo.png
    alt: sophron cowork Logo
  actions:
    - theme: brand
      text: Download
      link: '#quick-install'
    - theme: alt
      text: Source Repository
      link: https://github.com/tyro668/sophron-cowork-desktop

features:
  - icon: 🚀
    title: One-Click Install
    details: Pre-built installers for Windows (.exe) and macOS (.dmg). No terminal or coding knowledge required.
  - icon: 🤖
    title: Data Processing Agent
    details: Analyze spreadsheets, clean messy datasets, summarize reports, extract structured information, and prepare deliverables from workspace files.
  - icon: 🔒
    title: VM Sandbox Isolation
    details: WSL2 (Windows) and Lima (macOS) powered VM isolation. All commands execute in a secure Linux environment, protecting your host system.
  - icon: 🧰
    title: Built-in Skills
    details: Generate data reports, PPTX, DOCX, XLSX, and PDF documents with built-in workflows. Create custom skills with the skill-creator toolkit.
  - icon: 🔌
    title: MCP Tool Integration
    details: Connect to browsers, Notion, and desktop apps via Model Context Protocol. Extend AI capabilities beyond file management.
  - icon: 🖥️
    title: GUI Automation
    details: Control and automate desktop GUI applications via computer use. Recommended model — Gemini-3-Pro for best results.
  - icon: 📡
    title: Remote Control
    details: Send commands and receive results via Feishu (Lark) and Slack integration. Automate workflows across collaboration platforms.
  - icon: 🛡️
    title: Free & Open Source
    details: MIT licensed. Work locally or sign in to a compatible Analysis Space service to sync selected data.
---

<style>
.faq-section {
  max-width: 800px;
  margin: 0 auto;
  padding: 48px 24px;
}
.faq-section h2 {
  text-align: center;
  font-size: 2em;
  margin-bottom: 32px;
}
.faq-item {
  margin-bottom: 24px;
}
.faq-item h3 {
  font-size: 1.1em;
  margin-bottom: 8px;
}
.faq-item p {
  color: var(--vp-c-text-2);
  line-height: 1.7;
}

.comparison-section {
  max-width: 700px;
  margin: 0 auto;
  padding: 32px 24px 48px;
}
.comparison-section h2 {
  text-align: center;
  font-size: 2em;
  margin-bottom: 24px;
}
.comparison-section table {
  width: 100%;
  border-collapse: collapse;
}
.comparison-section th, .comparison-section td {
  padding: 12px 16px;
  border: 1px solid var(--vp-c-divider);
  text-align: center;
}
.comparison-section th {
  background: var(--vp-c-bg-soft);
}

.install-section {
  max-width: 700px;
  margin: 0 auto;
  padding: 32px 24px;
}
.install-section h2 {
  text-align: center;
  font-size: 2em;
  margin-bottom: 24px;
}
</style>

<div class="comparison-section">

## How It Compares

|                 | MCP & Skills | Remote Control | GUI Automation |
| --------------- | :----------: | :------------: | :------------: |
| Claude Cowork   |      ✓       |       ✗        |       ✗        |
| **sophron cowork** |    **✓**     |     **✓**      |     **✓**      |

</div>

<div id="quick-install" class="install-section">

## Quick Install

**Windows / macOS installers**

[Download the latest release](https://github.com/tyro668/sophron-cowork-desktop/releases/latest).

**Build from source**

```bash
git clone https://github.com/tyro668/sophron-cowork-desktop
cd sophron-cowork-desktop
npm install
npm run rebuild
npm run dev
```

</div>

<div class="faq-section">

## Connect to Analysis Space

Set `SOPHRON_ANALYSIS_ORIGIN` to the HTTPS origin of a compatible service. Fully quit and reopen the app, then sign in from the sidebar account menu. No model service is needed for sign-in or sync. See the [protocol and setup instructions](https://github.com/tyro668/sophron-cowork-desktop/blob/main/readme.md).

## Frequently Asked Questions

<div class="faq-item">

### What is sophron cowork?

sophron cowork is a free, open-source local data-processing agent for Windows and macOS. It helps analyze, clean, transform, summarize, and organize workspace files, spreadsheets, reports, and datasets — no terminal or coding knowledge required.

</div>

<div class="faq-item">

### What AI models are supported?

Claude (via Anthropic or OpenRouter), OpenAI-compatible APIs, and Chinese models including GLM (Zhipu AI), MiniMax, and Kimi. Any provider offering an OpenAI-compatible API endpoint can be configured.

</div>

<div class="faq-item">

### Is it free?

Yes. sophron cowork is completely free and open-source under the MIT license. You only pay for AI model API usage from your chosen provider.

</div>

<div class="faq-item">

### How does sandbox isolation work?

sophron cowork uses WSL2 (Windows) or Lima (macOS) to run all AI-executed commands inside an isolated Linux VM. Even if the AI makes a mistake, your host system files remain protected.

</div>

<div class="faq-item">

### Is my data safe?

The app processes files locally. Sign-in sends authorization requests to the configured Analysis Space service. Sync transfers the data you select. Model requests use the provider you choose.

</div>

<div class="faq-item">

### Does it work on Linux?

Pre-built installers are available for Windows and macOS. Linux users can build from source with the repository URL shown in the install section.

</div>

</div>
