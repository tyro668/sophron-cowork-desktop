// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { SecretsEditor, useSecretReview } from '../../src/renderer/components/secrets/secrets-ui';

function Review() {
  const { review, dialog } = useSecretReview();
  return (
    <>
      <button onClick={() => void review('api_key = exampleOnly123456')}>Review</button>
      {dialog}
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(['zh', 'en'])(
  'describes temporary storage on Mac and persistent storage elsewhere (%s)',
  async (lang) => {
    await i18n.changeLanguage(lang);
    for (const platform of ['darwin', 'win32']) {
      vi.stubGlobal('electronAPI', { platform, automation: { secrets: { list: () => [] } } });
      const mac = platform === 'darwin';
      render(
        <>
          <SecretsEditor kind="script" ownerId="demo" />
          <Review />
        </>
      );
      expect(screen.getByTitle(i18n.t(mac ? 'secrets.sessionHint' : 'secrets.hint'))).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: i18n.t('secrets.add') }));
      expect(
        screen.getByRole('button', { name: i18n.t(mac ? 'secrets.sessionUse' : 'secrets.save') })
      ).toBeTruthy();
      const input = () => screen.getByLabelText(i18n.t('secrets.value')) as HTMLInputElement;
      fireEvent.change(input(), { target: { value: 'example-only' } });
      fireEvent.click(screen.getByRole('button', { name: i18n.t('common.cancel') }));
      fireEvent.click(screen.getByRole('button', { name: i18n.t('secrets.add') }));
      expect(input().value).toBe('');
      fireEvent.click(screen.getByText('Review'));
      expect(
        screen.getByText(i18n.t(mac ? 'secrets.sessionReviewDesc' : 'secrets.reviewDesc'))
      ).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', {
          name: i18n.t(mac ? 'secrets.sessionReviewConfirm' : 'secrets.reviewConfirm'),
        })
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      cleanup();
    }
  }
);
