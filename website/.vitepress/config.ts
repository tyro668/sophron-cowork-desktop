import { defineConfig } from 'vitepress';

const SITE_URL = `${(process.env.SOPHRON_SITE_URL ?? '').replace(/\/+$/, '')}/`;
const SITE_BASE = new URL(SITE_URL, 'https://localhost').pathname;
const OG_IMAGE = `${SITE_URL}og-image.png`;
const REPOSITORY_URL = 'https://github.com/tyro668/sophron-cowork-desktop';
const PROJECT_DESCRIPTION =
  'Local data-processing AI agent desktop app for Windows and macOS with sandbox isolation, multi-model support, built-in Skills, MCP integration, GUI automation, and remote control.';
const FEATURE_LIST = [
  'One-click installers for Windows and macOS',
  'Local data processing for files, spreadsheets, reports, and datasets',
  'Multi-model support for Claude, GPT, Gemini, DeepSeek, GLM, MiniMax, Kimi, and OpenAI-compatible APIs',
  'VM sandbox isolation with WSL2 on Windows and Lima on macOS',
  'Built-in Skills for PPTX, DOCX, XLSX, and PDF workflows',
  'MCP integration for browsers, Notion, and other desktop tools',
  'GUI automation through computer use',
  'Remote control through Feishu (Lark) and Slack',
  'Sign-in and sync with compatible Analysis Space services',
];
const FAQ_ITEMS = [
  {
    question: 'What is sophron cowork?',
    answer:
      'sophron cowork is a free, open-source local data-processing agent for Windows and macOS. It helps analyze, clean, transform, summarize, and organize workspace files.',
  },
  {
    question: 'What AI models are supported?',
    answer:
      'sophron cowork supports Claude through Anthropic or OpenRouter, OpenAI-compatible APIs, and models such as Gemini, DeepSeek, GLM, MiniMax, and Kimi.',
  },
  {
    question: 'Is sophron cowork free?',
    answer:
      'Yes. sophron cowork is free and open-source under the MIT license. Users pay only for usage from their chosen AI model provider.',
  },
  {
    question: 'How does sandbox isolation work?',
    answer:
      'sophron cowork uses WSL2 on Windows and Lima on macOS to run AI-executed commands inside an isolated Linux VM when available, with path-based workspace restrictions as a baseline.',
  },
  {
    question: 'Where does the app send data?',
    answer:
      'The app processes files locally. Sign-in sends authorization requests to the configured Analysis Space service. Sync transfers the data you select. Model requests use the provider you choose.',
  },
];
const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}#organization`,
      name: 'sophron cowork contributors',
      url: SITE_URL,
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}#website`,
      name: 'sophron cowork',
      url: SITE_URL,
      inLanguage: ['en', 'zh-CN'],
      publisher: { '@id': `${SITE_URL}#organization` },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}#software`,
      name: 'sophron cowork',
      description: PROJECT_DESCRIPTION,
      url: SITE_URL,
      image: OG_IMAGE,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: ['Windows', 'macOS'],
      codeRepository: REPOSITORY_URL,
      downloadUrl: `${SITE_URL}#quick-install`,
      license: 'https://opensource.org/licenses/MIT',
      softwareVersion: '10.1.7',
      isAccessibleForFree: true,
      featureList: FEATURE_LIST,
      author: { '@id': `${SITE_URL}#organization` },
      publisher: { '@id': `${SITE_URL}#organization` },
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    },
    {
      '@type': 'FAQPage',
      '@id': `${SITE_URL}#faq`,
      url: SITE_URL,
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    },
  ],
};

export default defineConfig({
  title: 'sophron cowork',
  description:
    'Local data-processing AI agent desktop app for Windows & macOS with sandbox isolation, multi-model support, MCP tools, and Skills.',

  base: SITE_BASE,

  head: [
    ['link', { rel: 'icon', href: `${SITE_BASE}logo.png` }],
    [
      'link',
      { rel: 'alternate', type: 'text/plain', title: 'llms.txt', href: `${SITE_BASE}llms.txt` },
    ],
    [
      'link',
      {
        rel: 'alternate',
        type: 'text/markdown',
        title: 'Full AI context',
        href: `${SITE_BASE}llms-full.txt`,
      },
    ],
    [
      'link',
      {
        rel: 'alternate',
        type: 'application/json',
        title: 'sophron cowork project metadata',
        href: `${SITE_BASE}project.json`,
      },
    ],
    ['meta', { name: 'application-name', content: 'sophron cowork' }],
    [
      'meta',
      {
        name: 'robots',
        content: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
      },
    ],
    // Open Graph
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'sophron cowork — Local Data Agent Desktop App' }],
    [
      'meta',
      {
        property: 'og:description',
        content:
          'Free local data-processing AI agent for Windows & macOS. Process files, spreadsheets, reports, and datasets with sandbox isolation.',
      },
    ],
    ['meta', { property: 'og:image', content: OG_IMAGE }],
    ['meta', { property: 'og:url', content: SITE_URL }],
    // Twitter Card
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:title', content: 'sophron cowork — Local Data Agent Desktop App' }],
    [
      'meta',
      {
        name: 'twitter:description',
        content:
          'Free local data-processing AI agent for Windows & macOS. One-click install, multi-model, sandbox isolation.',
      },
    ],
    ['meta', { name: 'twitter:image', content: OG_IMAGE }],
    // SEO
    [
      'meta',
      {
        name: 'keywords',
        content:
          'sophron cowork, local data agent, data processing, AI agent, desktop app, spreadsheet analysis, report generation, MCP, Skills, sandbox, open source, Windows, macOS, multi-model',
      },
    ],
    // Schema.org JSON-LD
    ['script', { type: 'application/ld+json' }, JSON.stringify(STRUCTURED_DATA)],
  ],

  sitemap: process.env.SOPHRON_SITE_URL ? { hostname: SITE_URL } : undefined,

  themeConfig: {
    logo: '/logo.png',

    nav: [
      { text: 'Home', link: '/' },
      { text: 'Download', link: '/#quick-install' },
      { text: 'Source', link: REPOSITORY_URL },
    ],

    socialLinks: [],

    footer: {
      message: 'Released under the MIT License.',
      copyright: '© 2025-present sophron cowork contributors',
    },

    search: { provider: 'local' },
  },

  locales: {
    root: {
      label: 'English',
      lang: 'en',
    },
    zh: {
      label: '中文',
      lang: 'zh-CN',
      title: '九思助理',
      description: '免费开源、专注本地数据处理的 AI Agent 桌面应用，支持 Windows 和 macOS。',
      themeConfig: {
        nav: [
          { text: '首页', link: '/zh/' },
          { text: '下载', link: '/zh/#quick-install' },
          { text: '源码', link: REPOSITORY_URL },
        ],
        footer: {
          message: '基于 MIT 协议开源。',
          copyright: '© 2025-present sophron cowork contributors',
        },
      },
    },
  },
});
