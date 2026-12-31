// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsMigration } from '../../src/renderer/components/settings/SettingsMigration';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const code = 'A'.repeat(43);
function openSettings(existingId?: string, imported = false) {
  const counts = { projects: 3, rawTables: 4, devices: 1 };
  const success = (value: unknown) => ({ ok: true, value });
  const migration = {
    overview: vi.fn(async () =>
      success({
        current: imported ? 'other' : 'local',
        libraries: [
          { id: 'local', name: '', paused: [] },
          { id: 'other', name: 'Other', paused: ['gateway'] },
        ],
        counts,
      })
    ),
    exportLibrary: vi.fn(async () => success({ code, counts })),
    preview: vi.fn(async () =>
      success({
        ticket: 'preview-ticket',
        platform: 'darwin',
        version: '1.2.3',
        created: 1,
        bytes: 10000,
        counts,
        existingId,
      })
    ),
    restore: vi.fn(async () => success(undefined)),
    activate: vi.fn(async () => success(undefined)),
    switchLibrary: vi.fn(async () => success(undefined)),
    cancel: vi.fn(async () => success(undefined)),
  };
  vi.stubGlobal('electronAPI', { migration });
  render(<SettingsMigration />);
  expect(migration.overview).not.toHaveBeenCalled();
  return migration;
}

function click(key: string) {
  fireEvent.click(screen.getByRole('button', { name: 'migration.' + key }));
}

async function openPreview() {
  click('import');
  await screen.findByRole('button', { name: 'migration.preview' });
  const field = screen.getByLabelText('migration.code');
  expect(screen.getByRole('button', { name: 'migration.preview' }).hasAttribute('disabled')).toBe(
    true
  );
  fireEvent.change(field, { target: { value: code } });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'migration.preview' }).hasAttribute('disabled')).toBe(
      false
    )
  );
  click('preview');
  await screen.findByText('migration.source');
  expect(screen.queryByDisplayValue(code)).toBeNull();
}

it('requires confirmation before export and removes the code on close', async () => {
  const api = openSettings();
  click('export');
  await screen.findByText('migration.current');
  expect(api.exportLibrary).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').textContent).toContain('migration.scope');
  click('save');
  await screen.findByDisplayValue(code);
  click('done');
  expect(screen.queryByDisplayValue(code)).toBeNull();
});

it('discards cancelled previews and sends only the ticket and chosen name to restore', async () => {
  const api = openSettings();
  await openPreview();
  expect(api.preview).toHaveBeenCalledWith(code);
  click('cancel');
  expect(api.cancel).toHaveBeenCalledWith('preview-ticket');
  expect(api.restore).not.toHaveBeenCalled();
  await openPreview();
  fireEvent.change(screen.getByLabelText('migration.name'), { target: { value: ' Imported ' } });
  click('restore');
  await waitFor(() => expect(api.restore).toHaveBeenCalledWith('preview-ticket', 'Imported'));
});

it('routes an already imported package to its existing library', async () => {
  const api = openSettings('other');
  await openPreview();
  expect(screen.queryByText('migration.restore')).toBeNull();
  click('restart');
  await waitFor(() => expect(api.switchLibrary).toHaveBeenCalledWith('other'));
});

it('keeps the page to three actions and shows imported services only in Switch', async () => {
  const api = openSettings(undefined, true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
    'migration.import',
    'migration.export',
    'migration.switch',
  ]);
  expect(screen.queryByText('migration.scope')).toBeNull();
  expect(screen.queryByText('migration.current')).toBeNull();
  click('switch');
  const dialog = within(screen.getByRole('dialog'));
  await dialog.findByText('migration.gateway');
  expect(api.activate).not.toHaveBeenCalled();
  click('gateway');
  click('activate');
  await waitFor(() => expect(api.activate).toHaveBeenCalledWith('gateway'));
});

it('shows the destination before switching libraries and cleans up a preview on Escape', async () => {
  const api = openSettings();
  await openPreview();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(api.cancel).toHaveBeenCalledWith('preview-ticket');
  expect(screen.queryByRole('dialog')).toBeNull();
  click('switch');
  await screen.findByRole('combobox', { name: 'migration.destination' });
  expect(api.switchLibrary).not.toHaveBeenCalled();
  click('restart');
  await waitFor(() => expect(api.switchLibrary).toHaveBeenCalledWith('other'));
});
