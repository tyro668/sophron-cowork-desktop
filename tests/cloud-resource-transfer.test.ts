import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudSaveOptions, saveNewCloudDownload } from '../src/main/data/cloud-download';
import { AnalysisSpaceCommandService } from '../src/main/data/analysis-space-command-service';
import type { DataPipelineStore } from '../src/main/data/data-pipeline-store';
import { IPC_INPUT_SCHEMAS } from '../src/shared/contracts/ipc/schemas';
import { MAX_CLOUD_UPLOAD_BYTES } from '../src/shared/personal-analysis';

const project = { spaceId: 'space', projectId: 'project', folderId: 'folder' };
const connection = { apiOrigin: 'https://example.org', connectionMode: 'account' as const };
const bytes = new Uint8Array([80, 75, 0, 128, 255]);
const table = { ...project, tableId: 'new', tableName: 'orders', kind: 'base', version: 1 };
const file = { ...project, fileId: 'new', fileName: 'orders.xlsx', version: 1 };
const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }));
const service = () =>
  new AnalysisSpaceCommandService(
    {} as DataPipelineStore,
    () => ({ apiOrigin: '', apiKey: '', updatedAt: 0 }),
    {
      createRawTable: vi.fn(),
      getPersonalAnalysisConnection: vi
        .fn()
        .mockResolvedValue({ apiOrigin: connection.apiOrigin, accessToken: 'fixture' }),
    }
  );
afterEach(() => vi.unstubAllGlobals());

describe('project transfers', () => {
  it('rejects update targets, oversize payloads, invalid extensions and renderer paths at IPC', () => {
    const input = { ...connection, ...project, kind: 'file', name: 'test.xlsx', bytes };
    const [create] = IPC_INPUT_SCHEMAS['data.createCloudResource'];
    expect(create.safeParse(input).success).toBe(true);
    for (const extra of [
      { fileId: 'original' },
      { tableId: 'original' },
      { writeMode: 'REPLACE' },
      { name: 'foo.js' },
      { name: '../file.csv' },
      { bytes: new Uint8Array(MAX_CLOUD_UPLOAD_BYTES + 1) },
      { bytes: [] },
    ])
      expect(create.safeParse({ ...input, ...extra }).success).toBe(false);
    const [save] = IPC_INPUT_SCHEMAS['data.saveCloudResource'];
    const payload = { ...connection, kind: 'table', tableId: 't', tableName: 'report' };
    expect(save.safeParse(payload).success).toBe(true);
    expect(save.safeParse({ ...payload, path: '/tmp/test' }).success).toBe(false);
  });
  it('uses the original XLSX bytes both ways, creates once, never forwards credentials to storage', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ uploadId: 'slot', uploadUrl: 'https://storage.example/put' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(ok(file))
      .mockResolvedValueOnce(ok({ downloadUrl: 'https://storage.example/get' }))
      .mockResolvedValueOnce(new Response(bytes));
    vi.stubGlobal('fetch', fetchMock);
    const api = service();
    await expect(
      api.createCloudResource({
        ...connection,
        ...project,
        bytes,
        name: file.fileName,
        kind: 'file',
      })
    ).resolves.toEqual({ id: file.fileId, name: file.fileName, version: 1 });
    const response = await api.downloadCloudResource({ ...connection, ...file, kind: 'file' });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/drive\/files\/upload\/url$/);
    expect(Buffer.from(fetchMock.mock.calls[1][1].body)).toEqual(Buffer.from(bytes));
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/drive\/files$/);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      uploadId: 'slot',
      expectedVersion: 0,
    });
    for (const i of [1, 4]) {
      const init = fetchMock.mock.calls[i][1];
      expect(init.credentials).toBe('omit');
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).has('Authorization')).toBe(false);
    }
  });
  it('exports an analysis table without a write or an import', async () => {
    const content = Buffer.from('\ufeffcode\r\n0007\r\n');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ taskId: 'task', status: 'RUNNING' }))
      .mockResolvedValueOnce(ok({ status: 'DONE', downloadUrl: 'https://storage.example/object' }))
      .mockResolvedValueOnce(new Response(content));
    vi.stubGlobal('fetch', fetchMock);
    const response = await service().downloadCloudResource({
      ...connection,
      kind: 'table',
      tableId: 'analysis',
      tableName: 'Totals',
    });
    expect(Buffer.from(await response.arrayBuffer())).toEqual(content);
    expect(fetchMock.mock.calls[0][0]).toMatch(/tables\/analysis\/exports$/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it.each([table, { ...table, kind: 'analysis' }, { ...table, projectId: 'other' }, null])(
    'publishes only after a matching base table receipt (%j)',
    async (receipt) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(ok([{ datasourceId: 'ds' }]))
        .mockResolvedValueOnce(
          ok({ uploadTaskId: 'slot', tableId: 'new', uploadUrl: 'https://storage.example/new' })
        )
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(ok({ taskId: 'task', status: 'RUNNING', tableId: 'new' }))
        .mockResolvedValueOnce(ok({ status: 'DONE', tableId: 'new', table: receipt }));
      vi.stubGlobal('fetch', fetchMock);
      const csv = '\ufeffcode,total\r\n0007,0\r\n';
      const request = service().createCloudResource({
        ...connection,
        ...project,
        name: table.tableName,
        kind: 'table',
        bytes: new TextEncoder().encode(csv),
      });
      if (receipt === table)
        await expect(request).resolves.toEqual({ id: 'new', name: table.tableName, version: 1 });
      else await expect(request).rejects.toThrow('CLOUD_PUBLICATION_UNCONFIRMED');
      const input = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(input).toMatchObject({ ...project, writeMode: 'CREATE', datasourceId: 'ds' });
      expect(input).not.toHaveProperty('tableId');
      expect(fetchMock.mock.calls[2][1].body).toEqual(csv);
      expect(fetchMock).toHaveBeenCalledTimes(5);
    }
  );
  it('does not finalize or leak a ticket when a PUT fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        ok({ uploadId: 'slot', uploadUrl: 'https://storage.example/temporary' })
      )
      .mockRejectedValueOnce(new Error('temporary'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      service().createCloudResource({
        ...connection,
        ...project,
        name: file.fileName,
        kind: 'file',
        bytes,
      })
    ).rejects.toThrow(/^Upload drive file: network error$/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it.each(['account', 'apiKey'] as const)(
    'refuses another origin before any %s transfer',
    async (connectionMode) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const changed = { connectionMode, apiOrigin: 'https://other.example.org' };
      await expect(
        service().createCloudResource({
          ...changed,
          ...project,
          name: file.fileName,
          kind: 'file',
          bytes,
        })
      ).rejects.toThrow();
      await expect(
        service().downloadCloudResource({ ...changed, ...file, kind: 'file' })
      ).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );
  it('requires UTF-8 for a new base table before requesting a ticket', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      service().createCloudResource({
        ...connection,
        ...project,
        name: 'new',
        kind: 'table',
        bytes,
      })
    ).rejects.toThrow('CLOUD_CSV_ENCODING');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('keeps raw bytes, enforces the output extension and refuses to replace local files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cloud-save-'));
    try {
      const opts = cloudSaveOptions({
        ...connection,
        kind: 'table',
        tableId: 'analysis',
        tableName: '../report',
      });
      expect(opts.defaultPath).toBe('_report.csv');
      const dest = join(dir, 'file');
      const fetchNew = vi.fn(async () => new Response(bytes));
      expect(await saveNewCloudDownload(dest, 'xlsx', fetchNew)).toEqual({
        name: 'file.xlsx',
        canceled: false,
        bytes: bytes.length,
      });
      expect(await readFile(`${dest}.xlsx`)).toEqual(Buffer.from(bytes));
      await writeFile(`${dest}.csv`, 'original');
      await expect(saveNewCloudDownload(dest, 'csv', fetchNew)).rejects.toThrow(
        'CLOUD_SAVE_EXISTS'
      );
      expect(await readFile(`${dest}.csv`, 'utf8')).toBe('original');
      expect(fetchNew).toHaveBeenCalledTimes(1);
      await expect(
        saveNewCloudDownload(join(dir, 'partial'), 'csv', async () => {
          throw new Error('failed');
        })
      ).rejects.toThrow('failed');
      expect((await readdir(dir)).sort()).toEqual(['file.csv', 'file.xlsx']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
