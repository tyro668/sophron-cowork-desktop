import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const chatViewPath = path.resolve(process.cwd(), 'src/renderer/components/ChatView.tsx');
const chatHeaderPath = path.resolve(process.cwd(), 'src/renderer/components/chat/ChatHeader.tsx');
const chatComposerPath = path.resolve(
  process.cwd(),
  'src/renderer/components/chat/ChatComposerForm.tsx'
);
const permissionPolicySelectorPath = path.resolve(
  process.cwd(),
  'src/renderer/components/PermissionPolicySelector.tsx'
);
const zhLocalePath = path.resolve(process.cwd(), 'src/shared/i18n/locales/zh.json');
const enLocalePath = path.resolve(process.cwd(), 'src/shared/i18n/locales/en.json');

function readChatView() {
  return fs.readFileSync(chatViewPath, 'utf8');
}

function readChatHeader() {
  return fs.readFileSync(chatHeaderPath, 'utf8');
}

function readChatComposer() {
  return fs.readFileSync(chatComposerPath, 'utf8');
}

describe('ChatView layout', () => {
  it('keeps messages compact while allowing the composer to match the wide mockup', () => {
    const source = readChatView();
    const composer = readChatComposer();
    expect(source).toContain('max-w-[980px]');
    expect(composer).toContain('max-w-[980px]');
    expect(source).not.toContain('max-w-[1040px]');
    expect(composer).not.toContain('max-w-[1040px]');
  });

  it('uses a quieter header treatment without a left app-name label', () => {
    const source = readChatHeader();
    expect(source).toContain('<div aria-hidden="true" />');
    expect(source).toContain(
      'glass-panel-header titlebar-drag jade-chat-header relative grid h-16'
    );
    expect(source).not.toContain('tracking-[0.08em] uppercase text-text-muted');
  });

  it('renders symmetric back-to-top and scroll-to-bottom triggers at top and bottom of the message area', () => {
    const viewSource = readChatView();
    const headerSource = readChatHeader();
    expect(viewSource).toContain("t('chat.backToTop')");
    expect(viewSource).toContain("t('chat.scrollToBottom')");
    expect(viewSource).toContain('left-1/2 top-3 z-20 -translate-x-1/2');
    expect(viewSource).toContain('bottom-3 left-1/2 z-20 -translate-x-1/2');
    expect(viewSource).toContain('onClick={scrollToConversationTop}');
    expect(viewSource).toContain('onClick={scrollToConversationBottom}');
    expect(headerSource).not.toContain("t('chat.backToTop')");
  });

  it('defines back-to-top text in the chat i18n namespace', () => {
    const zh = JSON.parse(fs.readFileSync(zhLocalePath, 'utf8'));
    const en = JSON.parse(fs.readFileSync(enLocalePath, 'utf8'));

    expect(zh.chat.backToTop).toBe('回到顶部');
    expect(en.chat.backToTop).toBe('Back to top');
    expect(zh.chat.autoReview).toBe('自动审查');
    expect(en.chat.autoReview).toBe('Auto review');
    expect(zh.chat.permissionPolicyDefault).toBe('默认权限');
    expect(zh.chat.permissionPolicyAutoReview).toBe('自动审查');
    expect(zh.chat.permissionPolicyFullAccess).toBe('完全访问权限');
    expect(en.chat.permissionPolicyDefault).toBe('Default permissions');
    expect(en.chat.permissionPolicyAutoReview).toBe('Auto review');
    expect(en.chat.permissionPolicyFullAccess).toBe('Full access');
  });

  it('uses a compact rounded composer shell with bottom toolbar controls', () => {
    const viewSource = readChatView();
    const composerSource = readChatComposer();
    expect(composerSource).toContain('chat-composer-panel flex min-h-[128px]');
    expect(composerSource).toContain('sm:min-h-[148px]');
    expect(composerSource).toContain('min-h-[58px]');
    expect(composerSource).toContain('sm:min-h-[68px]');
    expect(composerSource).not.toContain('min-h-[150px]');
    expect(composerSource).not.toContain('sm:min-h-[168px]');
    expect(composerSource).toContain('PermissionPolicySelector');
    expect(composerSource).toContain('showPermissionMenu');
    expect(viewSource).toContain('handlePermissionMenuOpenChange');
    expect(composerSource).toContain('onClick={onModelButtonClick}');
    expect(composerSource).toContain('open={showModelMenu}');
    expect(composerSource).toContain('onSelect={onModelOptionClick}');
    expect(viewSource).toContain(
      'onModelOptionClick={(configSetId) => void handleModelOptionClick(configSetId)}'
    );
  });

  it('uses a shared permission policy dropdown with all three modes', () => {
    const source = fs.readFileSync(permissionPolicySelectorPath, 'utf8');
    expect(source).toContain("'default'");
    expect(source).toContain("'auto_review'");
    expect(source).toContain("'full_access'");
    expect(source).toContain("t('chat.permissionPolicyDefault')");
    expect(source).toContain("t('chat.permissionPolicyAutoReview')");
    expect(source).toContain("t('chat.permissionPolicyFullAccess')");
    expect(source).toContain('permissionPolicy: policy');
  });
});
