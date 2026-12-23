// @vitest-environment happy-dom
import React from 'react';
import {
  cleanup,
  act,
  fireEvent,
  render as renderUi,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import './i18n-test';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
const render = (ui: React.ReactElement) => renderUi(ui, { wrapper: ConfirmDialogProvider });
import {
  automationToDraft,
  draftToPayload,
} from '../../src/renderer/components/settings/schedule/model';
import { useAppStore } from '../../src/renderer/store';
import { CloudSyncEditor } from '../../src/renderer/components/settings/schedule/cloud-sync-editor';
import {
  RawTableAutomations,
  ResultTableAutomations,
} from '../../src/renderer/components/data-view/table-automations';
import type { DataRawTable, DataResultTable } from '../../src/shared/contracts';
import type { AutomationActionNode } from '../../src/shared/automation/types';

// Keep the tests focused on resource selection; native Radix controls are covered
// by the UI primitives suite and the browser interaction check.
vi.mock('../../src/renderer/components/settings/schedule/editor-controls', () => ({
  FormRow: ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
    <label>
      {label}
      {children}
    </label>
  ),
  RequiredLabel: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SubGroupRow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  FlushSelect: ({
    value,
    options,
    placeholder,
    onChange,
    disabled,
    footer,
  }: {
    value: string;
    options: Array<{ value: string; label: string }>;
    placeholder: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    footer?: React.ReactNode;
  }) => (
    <>
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {footer}
    </>
  ),
  ConfigRow: ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
    <label>
      {label}
      {children}
    </label>
  ),
  FieldStack: ({ label, children }: { label: React.ReactNode; children: React.ReactNode }) => (
    <label>
      {label}
      {children}
    </label>
  ),
  ConfigSection: ({
    title,
    children,
  }: {
    icon: React.ReactNode;
    title: string;
    children: React.ReactNode;
  }) => (
    <section>
      {title}
      {children}
    </section>
  ),
}));
const listTables = vi.fn();
const listFiles = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    mainView: 'data',
    appConfig: null,
    desktopAuthStatus: { authenticated: true, apiOrigin: 'https://cloud.example', updatedAt: 0 },
    pendingTableAutomationNavigation: null,
  });
  (window as { electronAPI?: unknown }).electronAPI = {
    data: {
      listCloudSpaces: async () => ({
        spaces: [
          { spaceId: 's', spaceName: 'Space' },
          { spaceId: 'other', spaceName: 'Other space' },
        ],
      }),
      listCloudProjects: async () => ({ projects: [{ projectId: 'p', projectName: 'Project' }] }),
      listCloudTables: listTables,
      listCloudDriveFiles: listFiles,
    },
    automation: {
      getTablePolicy: async () => ({ runOnChange: false, runOnTrigger: true }),
      list: async () => ({
        automations: [
          {
            id: 'auto',
            name: 'Scheduled import',
            status: 'enabled',
            actionGraph: {
              nodes: [{ type: 'cloud.sync', config: { direction: 'input', rawTableId: 'in' } }],
            },
          },
        ],
        groupCounts: {},
      }),
    },
  };
  listTables.mockResolvedValue({
    tables: [
      { tableId: 'a', tableName: 'Analysis only', kind: 'analysis' },
      { tableId: 'b', tableName: 'Base only', kind: 'base' },
    ],
    hasMore: false,
  });
  listFiles.mockResolvedValue({
    files: [
      { fileId: 'f', fileName: 'Writable.csv', fileType: 'csv', writable: true, version: 3 },
      { fileId: 'x', fileName: 'Workbook.xlsx', fileType: 'excel' },
      { fileId: 'r', fileName: 'Read-only.csv', fileType: 'csv', writable: false },
    ],
    hasMore: false,
  });
});
afterEach(cleanup);

describe('cloud automation resource directions', () => {
  it('keeps a paused migration disabled in the editor until explicitly enabled', () => {
    const draft = automationToDraft({
      name: 'Legacy',
      enabled: true,
      status: 'paused',
      trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      actionGraph: {
        version: 1,
        edges: [],
        nodes: [
          {
            id: 'n',
            type: 'cloud.sync',
            enabled: true,
            config: { direction: 'output' },
          },
        ],
      },
    } as never);
    expect(draft.enabled).toBe(false);
    expect(draftToPayload(draft, null).enabled).toBe(false);
    expect(draftToPayload({ ...draft, enabled: true }, null).enabled).toBe(true);
    expect(draft.trigger).toMatchObject({ kind: 'daily', times: ['09:00'] });
  });

  it('filters analysis/base sources and clears the prior remote table when switching kind', async () => {
    const onChange = vi.fn();
    const node: AutomationActionNode = {
      id: 'n',
      type: 'cloud.sync',
      enabled: true,
      config: {
        direction: 'input',
        spaceId: 's',
        projectId: 'p',
        tableKind: 'analysis',
        tableId: 'a',
        rawTableId: 'in',
      },
    };
    const { rerender } = render(
      <CloudSyncEditor node={node} rawTables={[]} resultTables={[]} onChange={onChange} />
    );
    await screen.findByRole('option', { name: 'Analysis only' });
    expect(screen.queryByRole('option', { name: 'Base only' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Source type'), { target: { value: 'base' } });
    const next = onChange.mock.calls[0][0];
    expect(next.config).toMatchObject({
      tableKind: 'base',
      rawTableId: 'in',
      tableId: undefined,
    });
    rerender(<CloudSyncEditor node={next} rawTables={[]} resultTables={[]} onChange={onChange} />);
    await screen.findByRole('option', { name: 'Base only' });
    expect(screen.queryByRole('option', { name: 'Analysis only' })).toBeNull();
    expect(listFiles).not.toHaveBeenCalled();
  });
  it('excludes Excel/read-only output targets and clears the file/version when changing project scope', async () => {
    const onChange = vi.fn();
    render(
      <CloudSyncEditor
        node={{
          id: 'n',
          type: 'cloud.sync',
          enabled: true,
          config: {
            direction: 'output',
            type: 'drive_file',
            resultTableId: 'out',
            spaceId: 's',
            projectId: 'p',
            writeMode: 'append',
            fileId: 'f',
            version: 3,
          },
        }}
        rawTables={[]}
        resultTables={[]}
        onChange={onChange}
      />
    );
    await screen.findByRole('option', { name: 'Writable.csv' });
    expect(screen.queryByRole('option', { name: 'Workbook.xlsx' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Read-only.csv' })).toBeNull();
    expect(listFiles).toHaveBeenCalledWith(expect.objectContaining({ fileType: 'csv' }));
    fireEvent.change(screen.getByLabelText('Analysis space'), { target: { value: 'other' } });
    expect(onChange.mock.calls[0][0].config).toMatchObject({
      spaceId: 'other',
      projectId: '',
      fileId: undefined,
      version: undefined,
      resultTableId: 'out',
    });
    expect(listTables).not.toHaveBeenCalled();
  });
  it('clears the previous raw target and creates a sync key only when requested', async () => {
    const onChange = vi.fn();
    render(
      <CloudSyncEditor
        node={{
          id: 'in',
          type: 'cloud.sync',
          enabled: true,
          config: {
            direction: 'input',
            rawTableId: 'old',
            rawTableName: 'Existing',
            syncKey: 'old-key',
          },
        }}
        rawTables={
          [
            { id: 'old', name: 'Existing' },
            { id: 'new', name: 'Orders' },
          ] as DataRawTable[]
        }
        resultTables={[]}
        onChange={onChange}
      />
    );
    const open = screen.getByTestId('raw-table-tree-select-trigger');
    fireEvent.click(open);
    fireEvent.click(await screen.findByText('Orders'));
    expect(onChange.mock.calls.at(-1)?.[0].config).toMatchObject({
      rawTableId: 'new',
      rawTableName: 'Orders',
      syncKey: 'old-key',
    });
    fireEvent.click(open);
    fireEvent.click(await screen.findByTestId('raw-table-tree-select-clear'));
    const config = onChange.mock.calls.at(-1)?.[0].config;
    expect(config).toMatchObject({
      rawTableId: undefined,
      rawTableName: undefined,
      syncKey: expect.any(String),
    });
    expect(config.syncKey).not.toBe('old-key');
  });

  it('uses the result tree for the local upload source without offering raw tables', async () => {
    const onChange = vi.fn();
    render(
      <CloudSyncEditor
        node={{ id: 'out', type: 'cloud.sync', enabled: true, config: { direction: 'output' } }}
        rawTables={[{ id: 'same', name: 'Raw inventory' }] as DataRawTable[]}
        resultTables={[{ id: 'same', name: 'Inventory result' }] as DataResultTable[]}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByTestId('result-table-tree-select-trigger'));
    const tree = await screen.findByRole('tree');
    expect(tree.textContent).not.toContain('Raw inventory');
    fireEvent.click(screen.getByText('Inventory result'));
    expect(onChange.mock.calls.at(-1)?.[0].config.resultTableId).toBe('same');
  });

  it('finds input associations from actions and opens the existing automation', async () => {
    render(<RawTableAutomations rawTable={{ id: 'in', name: 'Input' } as never} />);
    const item = await screen.findByRole('listitem', { name: 'Scheduled import' });
    fireEvent.click(within(item).getByRole('button', { name: 'Configure' }));
    await waitFor(() =>
      expect(useAppStore.getState().pendingTableAutomationNavigation).toEqual({
        automationId: 'auto',
        returnTarget: { kind: 'raw_table', id: 'in' },
      })
    );
    expect(useAppStore.getState().mainView).toBe('automation');
  });
});

describe('table association conditions', () => {
  function installAssociations(kind: 'raw' | 'result' = 'raw') {
    const rows = ['one', 'two'].map((id) => ({
      id,
      name: id,
      status: 'enabled',
      enabled: true,
      tableBindings: [
        { kind, tableId: 'table', runOnChange: id === 'one', runOnTrigger: id === 'two' },
      ],
      actionGraph: {
        version: 1,
        nodes: [{ id: 'process', type: 'test', enabled: true, config: {} }],
        edges: [],
      },
    }));
    const policy = { runOnChange: true, runOnTrigger: false };
    const setPolicy = vi.fn(async (_table, patch) => Object.assign(policy, patch));
    const replace = vi.fn(async (_table, previousId, nextId) => {
      rows.find((a) => a.id === previousId)!.tableBindings = [];
      rows.find((a) => a.id === nextId)!.tableBindings = [{ kind, tableId: 'table', ...policy }];
    });
    const update = vi.fn(async (id, patch) => {
      const row = rows.find((a) => a.id === id)!;
      Object.assign(row, patch);
      return row;
    });
    Object.assign(
      (window as unknown as { electronAPI: { automation: object } }).electronAPI.automation,
      {
        list: async () => ({ automations: rows, groupCounts: {} }),
        get: async (id: string) => rows.find((a) => a.id === id),
        update,
        getTablePolicy: async () => ({ ...policy }),
        setTablePolicy: setPolicy,
        replaceTableAssociation: replace,
      }
    );
    return { rows, update, policy, setPolicy, replace };
  }
  function panel(grid: boolean, kind: 'raw' | 'result' = 'raw') {
    const f = installAssociations(kind);
    f.rows.forEach((r) => Object.assign(r, { trigger: { kind: 'manual' } }));
    const runNow = vi.fn(async (_id: string) => ({ status: 'succeeded' }));
    Object.assign(
      (window as unknown as { electronAPI: { automation: object; data: object } }).electronAPI
        .automation,
      { runNow }
    );
    const close = vi.fn();
    const view = render(
      kind === 'raw' ? (
        <RawTableAutomations
          grid={grid}
          onNavigateAway={close}
          rawTable={{ id: 'table', name: 'Table' } as never}
        />
      ) : (
        <ResultTableAutomations
          grid={grid}
          onNavigateAway={close}
          resultTable={{ id: 'table', name: 'Table' } as never}
        />
      )
    );
    const row = (name = 'one') => screen.findByRole('listitem', { name });
    return { ...f, runNow, close, view, row };
  }
  for (const grid of [true, false]) {
    const mode = grid ? 'grid' : 'plain';
    it(`关联 ${mode}：运行失败显示原错误，重试只分发同一任务`, async () => {
      const p = panel(grid);
      p.runNow.mockResolvedValueOnce({ status: 'failed', error: 'disk full' } as never);
      const run = within(await p.row()).getByRole('button', { name: 'Run entire automation' });
      fireEvent.click(run);
      expect((await screen.findByRole('alert')).textContent).toContain('disk full');
      fireEvent.click(run);
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(p.runNow.mock.calls).toEqual([['one'], ['one']]);
      expect(p.update).not.toHaveBeenCalled();
    });
    it.each(['running', 'locked', 'invalid graph', 'invalid metadata'])(
      `关联 ${mode}：%s 不许执行或误改关联`,
      async (reason) => {
        const p = panel(grid);
        const a = p.rows[0];
        if (reason === 'running') a.status = 'running';
        else if (reason === 'locked') Object.assign(a, { lockedRunId: 'r' });
        else if (reason === 'invalid graph') Object.assign(a.actionGraph, { invalid: true });
        else Object.assign(a, { invalidMetadata: true });
        const item = within(await p.row());
        const run = item.getByRole('button', {
          name: 'Run entire automation',
        }) as HTMLButtonElement;
        fireEvent.click(run);
        expect(run.disabled).toBe(true);
        expect(p.runNow).not.toHaveBeenCalled();
        expect((item.getByRole('button', { name: 'Unlink' }) as HTMLButtonElement).disabled).toBe(
          true
        );
        expect(
          (item.getByRole('button', { name: 'Configure' }) as HTMLButtonElement).disabled
        ).toBe(false);
      }
    );
    it(`关联 ${mode}：仅解绑时不重连并行分支且不删除映射`, async () => {
      const p = panel(grid);
      const graph = p.rows[0].actionGraph;
      graph.nodes = ['a', 'b', 'c'].map((id) => ({ ...graph.nodes[0], id }));
      Object.assign(graph, {
        edges: [
          { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b', inputKey: 'source' },
          { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
        ],
      });
      const before = structuredClone(graph);
      fireEvent.click(within(await p.row()).getByRole('button', { name: 'Unlink' }));
      await waitFor(() => expect(p.update).toHaveBeenCalledOnce());
      expect(p.rows[0].tableBindings).toEqual([]);
      expect(p.rows[0].actionGraph).toEqual(before);
    });
    it(`关联 ${mode}：添加仅携带当前策略；从候选排除已绑定、锁定不可写`, async () => {
      const f = panel(grid);
      const extra = { ...f.rows[0], id: 'add', name: 'add', tableBindings: [] };
      f.rows.push(extra, { ...extra, id: 'locked', name: 'locked', lockedRunId: 'r' } as never);
      await f.row();
      const add = screen.getByRole('button', {
        name: grid ? 'Add link' : 'Add automation association',
      });
      fireEvent.keyDown(add, { key: 'Enter' });
      const target = await screen.findByRole('menuitem', { name: 'add' });
      expect(screen.queryByRole('menuitem', { name: 'one' })).toBeNull();
      const locked = screen.getByRole('menuitem', { name: 'locked' });
      expect(locked.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(target);
      await f.row('add');
      expect(f.update).toHaveBeenCalledTimes(1);
      expect(extra.tableBindings).toEqual([{ kind: 'raw', tableId: 'table', ...f.policy }]);
    });
  }
  it.each(['raw', 'result'] as const)(
    '关联 grid：%s 策略开关失败后恢复，重试成功不更改另一开关',
    async (kind) => {
      const p = panel(true, kind);
      p.setPolicy.mockRejectedValueOnce(Error('locked file'));
      await p.row();
      const box = screen.getByRole('checkbox', {
        name: 'Run with the automation',
      }) as HTMLInputElement;
      fireEvent.click(box);
      expect((await screen.findByRole('alert')).textContent).toContain('locked file');
      expect(box.checked).toBe(false);
      fireEvent.click(box);
      await waitFor(() => expect(box.disabled).toBe(false));
      expect(box.checked).toBe(true);
      expect(p.setPolicy).toHaveBeenLastCalledWith(
        { kind, tableId: 'table' },
        { runOnTrigger: true }
      );
      expect(p.policy).toEqual({ runOnChange: true, runOnTrigger: true });
      expect(p.update).not.toHaveBeenCalled();
    }
  );
  it.each(['raw', 'result'] as const)(
    '关联 grid：%s 换绑遭拒原行保留，再试换绑后跳转带返回目标',
    async (kind) => {
      const f = panel(true, kind);
      f.rows.push({ ...f.rows[0], id: 'three', name: 'three', tableBindings: [] });
      f.replace.mockRejectedValueOnce(Error('stale'));
      const change = async () => {
        fireEvent.click(within(await f.row()).getByRole('combobox'));
        fireEvent.click(await screen.findByRole('option', { name: 'three' }));
      };
      await change();
      expect((await screen.findByRole('alert')).textContent).toContain('stale');
      expect(f.rows[0].tableBindings).toHaveLength(1);
      await change();
      const next = await f.row('three');
      expect(f.replace).toHaveBeenLastCalledWith({ kind, tableId: 'table' }, 'one', 'three');
      expect(screen.getAllByRole('listitem')[0]).toBe(next);
      fireEvent.click(within(next).getByRole('button', { name: 'Configure' }));
      await act(async () => {});
      expect(f.close).toHaveBeenCalledOnce();
      expect(f.replace).toHaveBeenCalledTimes(2);
      expect(f.runNow).not.toHaveBeenCalled();
      expect(useAppStore.getState().pendingTableAutomationNavigation).toEqual({
        automationId: 'three',
        returnTarget: { kind: kind + '_table', id: 'table' },
      });
    }
  );
  it('关联 grid：删除同步步骤只跨接其前后继，不篡改平行边', async () => {
    const p = panel(true);
    const g = p.rows[0].actionGraph;
    g.nodes = ['a', 'sync', 'b', 'c'].map((id) => ({
      ...g.nodes[0],
      id,
      ...(id === 'sync'
        ? { type: 'cloud.sync', config: { direction: 'input', rawTableId: 'table' } }
        : {}),
    }));
    const branch = { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c', inputKey: 'mapped' };
    Object.assign(g, {
      edges: [
        branch,
        { id: 'as', sourceNodeId: 'a', targetNodeId: 'sync' },
        { id: 'sb', sourceNodeId: 'sync', targetNodeId: 'b' },
      ],
    });
    fireEvent.click(within(await p.row()).getByRole('button', { name: 'Unlink' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Step 2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(p.update).toHaveBeenCalledOnce());
    const next = p.rows[0].actionGraph;
    expect(next.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(next.edges).toHaveLength(2);
    expect(next.edges).toEqual(
      expect.arrayContaining([
        branch,
        expect.objectContaining({ sourceNodeId: 'a', targetNodeId: 'b' }),
      ])
    );
  });
  it('关联 grid：切换表时旧写入的延迟响应不能覆盖新表策略', async () => {
    const p = panel(true);
    let finish!: () => void;
    p.setPolicy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(p.policy);
        })
    );
    await p.row();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Run after this table updates' }));
    Object.assign(
      (window as unknown as { electronAPI: { automation: object; data: object } }).electronAPI
        .automation,
      {
        getTablePolicy: async ({ tableId }: { tableId: string }) => ({
          runOnTrigger: tableId === 'new',
          runOnChange: false,
        }),
      }
    );
    p.view.rerender(<RawTableAutomations grid rawTable={{ id: 'new', name: 'New' } as never} />);
    const box = () =>
      screen.getByRole('checkbox', { name: 'Run with the automation' }) as HTMLInputElement;
    await waitFor(() => expect(box().checked).toBe(true));
    finish();
    await waitFor(() => expect(box().disabled).toBe(false));
    expect(box().checked).toBe(true);
    expect(screen.queryByRole('listitem')).toBeNull();
  });
  it.each(['raw', 'result'] as const)(
    'lists every %s association under one shared table policy',
    async (kind) => {
      const f = installAssociations(kind);
      render(
        kind === 'raw' ? (
          <RawTableAutomations rawTable={{ id: 'table', name: 'Excel' } as never} />
        ) : (
          <ResultTableAutomations resultTable={{ id: 'table', name: 'Result' } as never} />
        )
      );
      const first = await screen.findByRole('listitem', { name: 'one' });
      const second = screen.getByRole('listitem', { name: 'two' });
      expect(within(first).queryByRole('checkbox')).toBeNull();
      expect(within(second).queryByRole('checkbox')).toBeNull();
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
      expect(screen.getByRole('group', { name: 'Trigger policy' })).toBeTruthy();
      expect(screen.getAllByRole('combobox')).toHaveLength(2);
      expect(within(first).getByRole('combobox').textContent).toContain('one');
      expect(within(second).getByRole('combobox').textContent).toContain('two');
      const change = screen.getByRole('checkbox', { name: 'Run after this table updates' });
      expect((change as HTMLInputElement).checked).toBe(true);
      fireEvent.click(change);
      await waitFor(() => expect(f.setPolicy).toHaveBeenCalledTimes(1));
      expect(f.setPolicy).toHaveBeenCalledWith({ kind, tableId: 'table' }, { runOnChange: false });
      expect(f.policy).toEqual({ runOnChange: false, runOnTrigger: false });
      expect(f.update).not.toHaveBeenCalled();
      expect(screen.queryByRole('switch')).toBeNull();
    }
  );
  it('associates a local raw table without adding a cloud download action', async () => {
    const f = installAssociations();
    f.rows.forEach((a) => {
      a.tableBindings = [];
    });
    render(<RawTableAutomations rawTable={{ id: 'table', name: 'Excel' } as never} />);
    const addButton = await screen.findByRole('button', { name: 'Add automation association' });
    await waitFor(() => expect((addButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.keyDown(addButton, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'one' }));
    await waitFor(() => expect(f.update).toHaveBeenCalledTimes(1));
    expect(f.rows[0].tableBindings).toEqual([
      { kind: 'raw', tableId: 'table', runOnChange: true, runOnTrigger: false },
    ]);
    expect(f.rows[0].actionGraph.nodes).toHaveLength(1);
    expect(f.rows[0].actionGraph.nodes[0].type).toBe('test');
    await screen.findByRole('listitem', { name: 'one' });
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add automation association' }), {
      key: 'Enter',
    });
    expect(await screen.findByRole('menuitem', { name: 'two' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'one' })).toBeNull();
  });
  it.each(['raw', 'result'] as const)(
    'switches an existing %s association directly from its row',
    async (kind) => {
      const f = installAssociations(kind);
      f.rows.push({ ...f.rows[0], id: 'three', name: 'three', tableBindings: [] });
      render(
        kind === 'raw' ? (
          <RawTableAutomations rawTable={{ id: 'table', name: 'Excel' } as never} />
        ) : (
          <ResultTableAutomations resultTable={{ id: 'table', name: 'Result' } as never} />
        )
      );
      const first = await screen.findByRole('listitem', { name: 'one' });
      expect(screen.getAllByRole('combobox')).toHaveLength(2);
      fireEvent.click(within(first).getByRole('combobox'));
      expect(await screen.findByRole('option', { name: 'one' })).toBeTruthy();
      expect(screen.queryByRole('option', { name: 'two' })).toBeNull();
      fireEvent.click(screen.getByRole('option', { name: 'three' }));
      await screen.findByRole('listitem', { name: 'three' });
      expect(f.replace).toHaveBeenCalledWith({ kind, tableId: 'table' }, 'one', 'three');
      expect(screen.queryByRole('listitem', { name: 'one' })).toBeNull();
      expect(screen.getByRole('listitem', { name: 'two' })).toBeTruthy();
      expect(screen.getAllByRole('combobox')[0].textContent).toContain('three');
      expect(f.setPolicy).not.toHaveBeenCalled();
    }
  );
  it('unlinks a plain association directly without a sync warning', async () => {
    const f = installAssociations();
    render(<RawTableAutomations rawTable={{ id: 'table', name: 'Excel' } as never} />);
    const item = await screen.findByRole('listitem', { name: 'one' });
    fireEvent.click(within(item).getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(f.update).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(f.rows[0].tableBindings).toEqual([]);
    expect(f.rows[0].actionGraph.nodes[0].type).toBe('test');
    expect(f.rows[1].tableBindings).toHaveLength(1);
  });
  it('removes result subscription and sync action in one update', async () => {
    const f = installAssociations('result');
    const row = f.rows[0] as unknown as import('../../src/shared/automation/types').Automation;
    row.actionGraph.nodes = [
      {
        id: 'push',
        type: 'cloud.sync',
        enabled: true,
        config: { direction: 'output', resultTableId: 'table' },
      },
    ];
    row.outputBindings = [{ resultTableId: 'table', runOnChange: true }];
    render(<ResultTableAutomations resultTable={{ id: 'table', name: 'Result' } as never} />);
    const item = await screen.findByRole('listitem', { name: 'one' });
    fireEvent.click(within(item).getByRole('button', { name: 'Unlink' }));
    const confirmation = await screen.findByRole('dialog');
    expect(within(confirmation).getByText(/Step 1:/)).toBeTruthy();
    expect(f.update).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    expect(f.update).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        (within(item).getByRole('button', { name: 'Unlink' }) as HTMLButtonElement).disabled
      ).toBe(false)
    );
    fireEvent.click(within(item).getByRole('button', { name: 'Unlink' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unlink' })
    );
    await waitFor(() => expect(f.update).toHaveBeenCalledTimes(1));
    expect(f.update.mock.calls[0][1]).toMatchObject({
      tableBindings: [],
      outputBindings: [],
      actionGraph: { nodes: [] },
    });
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'one' })).toBeNull());
    expect(screen.getByRole('listitem', { name: 'two' })).toBeTruthy();
  });
});
