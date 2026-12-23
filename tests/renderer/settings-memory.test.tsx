// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { SettingsMemory } from '../../src/renderer/components/settings/SettingsMemory';
import { memoryClient } from '../../src/renderer/features/memory/api/memory-client';
import type { CoreMemoryEntry, ProjectMemoryEntry } from '../../src/renderer/types';

const core: CoreMemoryEntry = {
  combinedKey: 'skills.Pipelines',
  key: 'Pipelines',
  category: 'skills',
  value: 'Check all joins before export.',
  status: 'pending',
  confidence: 0.9,
  confidenceSignals: {
    sourceType: 'llm_inference',
    extractionConfidence: 0.9,
    evidenceCount: 1,
    corroborationCount: 0,
    contradictionCount: 0,
    userVerified: false,
    calculationVersion: 1,
  },
  evidence: [],
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-12T00:00:00Z',
};
const project: ProjectMemoryEntry = {
  id: 'report',
  workspaceKey: '/example',
  workspaceLabel: 'Example',
  key: 'Sales',
  value: 'Calculate net revenue.',
  status: 'active',
  confidence: 0.95,
  confidenceSignals: core.confidenceSignals,
  evidence: [],
  createdAt: core.createdAt,
  updatedAt: core.createdAt,
};

async function renderMemory() {
  vi.spyOn(memoryClient, 'getOverview').mockResolvedValue({
    enabled: true,
    storageRoot: '',
    coreFilePath: '',
    projectFilePath: '',
    experienceFilePath: '',
    stateFilePath: '',
    coreCount: 1,
    projectCount: 1,
    experienceSessionCount: 0,
    experienceChunkCount: 0,
    sourceWorkspaceCount: 1,
    topSourceWorkspaces: [],
    failedSessionCount: 1,
    latestIngestionAt: null,
    latestError: null,
  });
  vi.spyOn(memoryClient, 'listCoreEntries').mockResolvedValue([core]);
  vi.spyOn(memoryClient, 'listProjectEntries').mockResolvedValue([project]);
  render(
    <ConfirmDialogProvider>
      <SettingsMemory />
    </ConfirmDialogProvider>
  );
  await screen.findByRole('heading', { name: core.key });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Memory settings', () => {
  it('keeps the title clean and confirms pending entries by their full stored key', async () => {
    const update = vi.spyOn(memoryClient, 'updateCoreEntry').mockResolvedValue(core);
    await renderMemory();
    expect(within(screen.getByRole('tabpanel')).getByText(core.key)).toBeTruthy();
    const detail = within(screen.getByRole('article'));
    expect(detail.getByText(core.combinedKey)).toBeTruthy();
    expect(detail.getByText(/待确认|Needs review/)).toBeTruthy();
    vi.mocked(memoryClient.listCoreEntries).mockResolvedValue([
      { ...core, status: 'active', confidence: 1 },
    ]);
    fireEvent.click(detail.getByRole('button', { name: /确认记忆|Confirm memory/ }));
    await waitFor(() =>
      expect(detail.queryByRole('button', { name: /确认记忆|Confirm memory/ })).toBeNull()
    );
    expect(update).toHaveBeenCalledWith(core.combinedKey, { status: 'active', confidence: 1 });
  });

  it('keeps the selected detail and available actions in sync with search and tabs', async () => {
    await renderMemory();
    const query = screen.getByRole('searchbox');
    fireEvent.change(query, { target: { value: 'REVENUE' } });
    expect(screen.getByRole('heading', { name: project.key })).toBeTruthy();
    expect(within(screen.getByRole('article')).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: /核心能力|Core/ }));
    expect(screen.queryByRole('article')).toBeNull();
    fireEvent.change(query, { target: { value: 'skills' } });
    expect(screen.getByRole('heading', { name: core.key })).toBeTruthy();
  });
});
