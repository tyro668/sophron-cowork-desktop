// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ElectronApi } from '../../src/shared/contracts/electron-api';
import { API_PROVIDER_PRESETS } from '../../src/shared/api-model-presets';
import './i18n-test';

const mocks = vi.hoisted(() => ({ seed: {} as Record<string, unknown> }));

import { memorySettings } from '../fixtures/application-settings';

describe('new API config set editor', () => {
  beforeEach(() => {
    mocks.seed = {};
  });

  it('keeps the first saved provider and model after save and remount', async () => {
    const { ConfigStore } = await import('../../src/main/config/config-store');
    const store = new ConfigStore(memorySettings(mocks.seed));
    (window as unknown as { electronAPI: ElectronApi }).electronAPI = {
      config: {
        get: async () => store.getAll(),
        getPresets: async () => API_PROVIDER_PRESETS,
        createSet: async (payload: Parameters<ElectronApi['config']['createSet']>[0]) => ({
          success: true,
          config: store.createSet(payload),
        }),
        updateSet: async (payload: Parameters<ElectronApi['config']['updateSet']>[0]) => ({
          success: true,
          config: store.updateSet(payload),
        }),
        save: async (payload: Parameters<ElectronApi['config']['save']>[0]) => {
          store.update(payload);
          return { success: true, config: store.getAll() };
        },
      },
    } as unknown as ElectronApi;
    const { useApiConfigState } = await import('../../src/renderer/hooks/useApiConfigState');
    const editor = renderHook(() => useApiConfigState());
    await waitFor(() => expect(editor.result.current.isLoadingConfig).toBe(false));

    await act(async () => {
      await editor.result.current.createConfigSet({ name: 'New', mode: 'blank' });
    });
    const selectedId = editor.result.current.selectedConfigSetId;
    expect(selectedId).not.toBe('default');
    expect(editor.result.current.providerUnset).toBe(true);
    expect(editor.result.current.hasUnsavedChanges).toBe(false);
    act(() => {
      editor.result.current.changeProvider('deepseek');
    });
    expect(editor.result.current.hasUnsavedChanges).toBe(true);
    act(() => {
      editor.result.current.changeProvider('openai');
    });
    act(() => {
      editor.result.current.setApiKey('sk-test');
      editor.result.current.toggleCustomModel();
    });
    act(() => {
      editor.result.current.setCustomModel('gpt-5.2');
    });
    let saved = false;
    await act(async () => {
      saved = await editor.result.current.handleSave();
    });
    expect({
      saved,
      error: editor.result.current.error,
      providerUnset: editor.result.current.providerUnset,
    }).toEqual({ saved: true, error: '', providerUnset: false });
    expect(store.getAll().configSets.find((set) => set.id === selectedId)?.provider).toBe('openai');
    expect(
      store.getAll().configSets.find((set) => set.id === selectedId)?.profiles.openai?.model
    ).toBe('gpt-5.2');
    // Saving a new set when the initial default is an empty placeholder promotes it to default.
    expect(store.getAll().activeConfigSetId).toBe(selectedId);
    expect(store.getAll().model).toBe('gpt-5.2');
    expect(editor.result.current.provider).toBe('openai');
    expect(editor.result.current.model).toBe('gpt-5.2');
    expect(editor.result.current.customModel).toBe('gpt-5.2');
    expect(editor.result.current.useCustomModel).toBe(true);

    // Reopening the page must select the persisted active set, not the
    // provisional "default" id used before the async config.get() resolves.
    store.switchSet({ id: selectedId });
    editor.unmount();
    const reopened = renderHook(() => useApiConfigState());
    await waitFor(() => expect(reopened.result.current.isLoadingConfig).toBe(false));
    expect(reopened.result.current.selectedConfigSetId).toBe(selectedId);
    expect(reopened.result.current.provider).toBe('openai');
    expect(reopened.result.current.model).toBe('gpt-5.2');
    expect(reopened.result.current.customModel).toBe('gpt-5.2');
    expect(reopened.result.current.useCustomModel).toBe(true);
    act(() => reopened.result.current.toggleCustomModel());
    expect(reopened.result.current.useCustomModel).toBe(false);
    expect(reopened.result.current.model).toBe(API_PROVIDER_PRESETS.openai.models[0]?.id);
  });

  it('unsets default config set, keeps selection, and preserves unset state across save and remount', async () => {
    mocks.seed = {
      provider: 'openai',
      customProtocol: 'openai',
      apiKey: 'sk-initial',
      baseUrl: 'https://api.openai.com/v1',
      model: API_PROVIDER_PRESETS.openai.models[0]?.id,
      isConfigured: true,
    };

    const { ConfigStore } = await import('../../src/main/config/config-store');
    const store = new ConfigStore(memorySettings(mocks.seed));
    (window as unknown as { electronAPI: ElectronApi }).electronAPI = {
      config: {
        get: async () => store.getAll(),
        getPresets: async () => API_PROVIDER_PRESETS,
        switchSet: async (payload: Parameters<ElectronApi['config']['switchSet']>[0]) => ({
          success: true,
          config: store.switchSet(payload),
        }),
        createSet: async (payload: Parameters<ElectronApi['config']['createSet']>[0]) => ({
          success: true,
          config: store.createSet(payload),
        }),
        deleteSet: async (payload: Parameters<ElectronApi['config']['deleteSet']>[0]) => ({
          success: true,
          config: store.deleteSet(payload),
        }),
        updateSet: async (payload: Parameters<ElectronApi['config']['updateSet']>[0]) => ({
          success: true,
          config: store.updateSet(payload),
        }),
        save: async (payload: Parameters<ElectronApi['config']['save']>[0]) => {
          store.update(payload);
          return { success: true, config: store.getAll() };
        },
      },
    } as unknown as ElectronApi;

    const { useApiConfigState } = await import('../../src/renderer/hooks/useApiConfigState');
    const editor = renderHook(() => useApiConfigState());
    await waitFor(() => expect(editor.result.current.isLoadingConfig).toBe(false));
    expect(editor.result.current.activeConfigSetId).toBe('default');
    expect(editor.result.current.selectedConfigSetId).toBe('default');

    // Unset default directly when there are no unsaved edits.
    await act(async () => {
      await editor.result.current.requestConfigSetSwitch('');
    });
    expect(editor.result.current.activeConfigSetId).toBe('');
    expect(editor.result.current.selectedConfigSetId).toBe('default');
    expect(store.getAll().activeConfigSetId).toBe('');
    expect(store.getAll().model).toBe('');

    // Saving edits to the viewed set must keep default unset.
    act(() => {
      editor.result.current.setApiKey('sk-updated');
    });
    let saved = false;
    await act(async () => {
      saved = await editor.result.current.handleSave();
    });
    expect(saved).toBe(true);
    expect(editor.result.current.activeConfigSetId).toBe('');
    expect(store.getAll().activeConfigSetId).toBe('');
    expect(store.getAll().configSets[0].profiles.openai?.apiKey).toBe('sk-updated');

    // Remounting keeps default unset and opens the first config set in the editor.
    editor.unmount();
    const reopened = renderHook(() => useApiConfigState());
    await waitFor(() => expect(reopened.result.current.isLoadingConfig).toBe(false));
    expect(reopened.result.current.activeConfigSetId).toBe('');
    expect(reopened.result.current.selectedConfigSetId).toBe('default');
    expect(reopened.result.current.apiKey).toBe('sk-updated');

    // Re-setting default, editing, then unsetting with unsaved changes prompts and saves before unsetting.
    await act(async () => {
      await reopened.result.current.requestConfigSetSwitch('default');
    });
    expect(reopened.result.current.activeConfigSetId).toBe('default');
    act(() => {
      reopened.result.current.setApiKey('sk-before-unset');
    });
    await act(async () => {
      await reopened.result.current.requestConfigSetSwitch('');
    });
    expect(reopened.result.current.pendingConfigSetAction).toEqual({
      type: 'switch',
      targetSetId: '',
    });
    await act(async () => {
      await reopened.result.current.saveAndContinuePendingConfigSetAction();
    });
    expect(reopened.result.current.activeConfigSetId).toBe('');
    expect(reopened.result.current.selectedConfigSetId).toBe('default');
    expect(store.getAll().configSets[0].profiles.openai?.apiKey).toBe('sk-before-unset');

    // Once default is unset, deleting the last remaining set succeeds and persists across remount.
    await act(async () => {
      await reopened.result.current.deleteConfigSet('default');
    });
    expect(reopened.result.current.configSets).toEqual([]);
    expect(reopened.result.current.activeConfigSetId).toBe('');
    expect(reopened.result.current.selectedConfigSetId).toBe('');
    expect(store.getAll().configSets).toEqual([]);

    reopened.unmount();
    const afterEmptyRemount = renderHook(() => useApiConfigState());
    await waitFor(() => expect(afterEmptyRemount.result.current.isLoadingConfig).toBe(false));
    expect(afterEmptyRemount.result.current.configSets).toEqual([]);
    expect(afterEmptyRemount.result.current.selectedConfigSetId).toBe('');

    // Creating a new blank set from empty restores editing cleanly, and saving
    // the first configured model automatically promotes it to default.
    await act(async () => {
      await afterEmptyRemount.result.current.requestCreateBlankConfigSet();
    });
    expect(afterEmptyRemount.result.current.configSets).toHaveLength(1);
    const recreatedId = afterEmptyRemount.result.current.configSets[0].id;
    expect(afterEmptyRemount.result.current.selectedConfigSetId).toBe(recreatedId);

    act(() => {
      afterEmptyRemount.result.current.changeProvider('deepseek');
    });
    act(() => {
      afterEmptyRemount.result.current.setApiKey('sk-first-model');
    });
    let savedFirst = false;
    await act(async () => {
      savedFirst = await afterEmptyRemount.result.current.handleSave();
    });
    expect(savedFirst).toBe(true);
    expect(afterEmptyRemount.result.current.activeConfigSetId).toBe(recreatedId);
    expect(store.getAll().activeConfigSetId).toBe(recreatedId);
    expect(store.getAll().model).toBe(API_PROVIDER_PRESETS.deepseek.models[0]?.id);

    // Adding a second model must NOT change the default model.
    await act(async () => {
      await afterEmptyRemount.result.current.requestCreateBlankConfigSet();
    });
    const secondId = afterEmptyRemount.result.current.selectedConfigSetId;
    expect(secondId).not.toBe(recreatedId);
    act(() => {
      afterEmptyRemount.result.current.changeProvider('openai');
    });
    act(() => {
      afterEmptyRemount.result.current.setApiKey('sk-second-model');
    });
    await act(async () => {
      await afterEmptyRemount.result.current.handleSave();
    });
    expect(afterEmptyRemount.result.current.activeConfigSetId).toBe(recreatedId);
    expect(store.getAll().activeConfigSetId).toBe(recreatedId);

    // Even after cancelling default, adding a third model must NOT become default.
    await act(async () => {
      await afterEmptyRemount.result.current.requestConfigSetSwitch('');
    });
    expect(store.getAll().activeConfigSetId).toBe('');
    await act(async () => {
      await afterEmptyRemount.result.current.requestCreateBlankConfigSet();
    });
    act(() => {
      afterEmptyRemount.result.current.changeProvider('anthropic');
    });
    act(() => {
      afterEmptyRemount.result.current.setApiKey('sk-third-model');
    });
    await act(async () => {
      await afterEmptyRemount.result.current.handleSave();
    });
    expect(afterEmptyRemount.result.current.activeConfigSetId).toBe('');
    expect(store.getAll().activeConfigSetId).toBe('');
  });
});
