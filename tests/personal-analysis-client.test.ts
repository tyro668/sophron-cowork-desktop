import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalAnalysisClient } from '../src/main/data/personal-analysis-client';

describe('PersonalAnalysisClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('preserves HTTP failure status when a proxy returns HTML', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>Unavailable</html>', { status: 503 }))
    );
    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'saved-key',
    });
    await expect(client.listSpaces()).rejects.toThrow('HTTP 503');
  });

  it('requires a configured API origin', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient();
    await expect(client.listSpaces()).rejects.toThrow('Cloud Space apiOrigin is not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires a configured API key when no access token is provided', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({ apiOrigin: 'http://mock.local' });
    await expect(client.listSpaces()).rejects.toThrow('Cloud Space apiKey is not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires a datasource id in upload input', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });
    await expect(
      client.uploadCsv({
        writeMode: 'CREATE',
        fileName: 'create.csv',
        tableName: 'Created Table',
        csv: 'name\nAlice\n',
        waitForDone: false,
      })
    ).rejects.toThrow('Cloud Space datasourceId is required for upload');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('downloads the complete drive Csv without forwarding the account token to storage', async () => {
    const csv = 'id,name\n' + Array.from({ length: 120 }, (_, index) => `${index},name`).join('\n');
    const fetchMock = vi.fn(async (url: string | URL, options?: RequestInit) => {
      if (String(url).includes('/drive/files/file%2Fid/download')) {
        expect(options?.headers).toMatchObject({ Authorization: 'Bearer account-token' });
        return jsonResponse({
          success: true,
          data: { downloadUrl: 'https://storage.example/full.csv' },
        });
      }
      expect(String(url)).toBe('https://storage.example/full.csv');
      expect(options?.headers).toBeUndefined();
      return new Response(csv);
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new PersonalAnalysisClient({
      apiOrigin: 'https://cloud.example',
      accessToken: 'account-token',
    });
    await expect(client.downloadDriveCsv('s', 'p', 'file/id')).resolves.toBe(csv);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('lists datasources from the configured service', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const href = String(url);

      if (href.endsWith('/api/personal/keys/token')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'token-1' },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/sources')) {
        return jsonResponse({
          success: true,
          data: [{ datasourceId: 'datasource-a', datasourceName: 'Datasource A' }],
        });
      }

      throw new Error(`Unexpected fetch ${href}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });

    await expect(client.listDatasources()).resolves.toEqual([
      { datasourceId: 'datasource-a', datasourceName: 'Datasource A' },
    ]);
  });

  it('lists tables with pagination and normalizes item responses', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const href = String(url);

      if (href.endsWith('/api/personal/keys/token')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'token-1' },
        });
      }

      const listUrl = new URL(href);
      if (
        listUrl.pathname === '/api/personal/analysis/v1/spaces/space-a/projects/project-a/tables'
      ) {
        expect(listUrl.searchParams.get('keyword')).toBe('sales');
        expect(listUrl.searchParams.get('page')).toBe('2');
        expect(listUrl.searchParams.get('pageSize')).toBe('50');
        expect(listUrl.searchParams.get('sortBy')).toBe('updatedAt');
        expect(listUrl.searchParams.get('sortOrder')).toBe('desc');
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                tableId: 'table-a',
                tableName: 'Sales A',
                projectId: 'project-a',
                rowCount: 12,
                columnCount: 3,
              },
            ],
            page: 2,
            pageSize: 50,
            total: 72,
            hasMore: false,
          },
        });
      }

      throw new Error(`Unexpected fetch ${href}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });

    await expect(
      client.listTables('space-a', 'project-a', {
        keyword: ' sales ',
        page: 2,
        pageSize: 50,
        sortBy: 'updatedAt',
        sortOrder: 'desc',
      })
    ).resolves.toEqual({
      tables: [
        {
          tableId: 'table-a',
          tableName: 'Sales A',
          projectId: 'project-a',
          rowCount: 12,
          columnCount: 3,
        },
      ],
      page: 2,
      pageSize: 50,
      total: 72,
      hasMore: false,
    });
  });

  it('uses the upload input datasource for uploads', async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const href = String(url);

      if (href.endsWith('/api/personal/keys/token')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'token-1' },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports/upload/url')) {
        expect(JSON.parse(String(init?.body))).toEqual(
          expect.objectContaining({ datasourceId: 'test-datasource' })
        );
        return jsonResponse({
          success: true,
          data: {
            uploadPipelineId: 'upl-1',
            tableId: 'table-created',
            uploadUrl: 'http://upload.local/csv',
          },
        });
      }

      if (href === 'http://upload.local/csv') {
        return new Response('', { status: 200 });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports') && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            pipelineId: 'upl-1',
            tableId: 'table-created',
            status: 'SUBMITTED',
          },
        });
      }

      throw new Error(`Unexpected fetch ${href}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });
    const result = await client.uploadCsv({
      writeMode: 'CREATE',
      datasourceId: 'test-datasource',
      fileName: 'create.csv',
      tableName: 'Created Table',
      csv: 'name\nAlice\n',
      waitForDone: false,
    });

    expect(result.tableId).toBe('table-created');
  });

  describe('bounded task polling', () => {
    const client = () =>
      new PersonalAnalysisClient({
        apiOrigin: 'https://cloud.example',
        accessToken: 'account-token',
      });
    const ok = (data: unknown) => jsonResponse({ success: true, data });
    const upload = () =>
      client().uploadCsv({
        writeMode: 'CREATE',
        datasourceId: 'ds',
        fileName: 'one.csv',
        tableName: 'one',
        csv: 'a\n1\n',
      });
    function mockImport() {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          ok({ tableId: 't', uploadTaskId: 'upload1', uploadUrl: 'https://cloud.example/put' })
        )
        .mockResolvedValueOnce(new Response(''))
        .mockResolvedValueOnce(ok({ taskId: 'import1', status: 'RUNNING', tableId: 't' }));
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    }
    it('waits past five seconds and tolerates a temporary gateway error without resubmitting an export', async () => {
      vi.useFakeTimers();
      const start = Date.now();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(ok({ pipelineId: 'export1', status: 'QUEUED' }))
        .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
        .mockImplementation((url: string) => {
          if (url === 'https://cloud.example/download')
            return Promise.resolve(new Response('a\n1\n'));
          return Promise.resolve(
            ok(
              Date.now() - start >= 32_000
                ? { status: 'DONE', downloadUrl: 'https://cloud.example/download' }
                : { status: 'RUNNING' }
            )
          );
        });
      vi.stubGlobal('fetch', fetchMock);
      const pending = expect(client().exportTableCsv('t')).resolves.toBe('a\n1\n');
      await vi.advanceTimersByTimeAsync(36_000);
      await pending;
      expect(fetchMock.mock.calls.filter(([, init]) => init.method === 'POST')).toHaveLength(1);
      expect(fetchMock.mock.calls.length).toBeLessThan(24);
      expect(vi.getTimerCount()).toBe(0);
    });
    it('keeps polling only the submitted import through a long computation', async () => {
      vi.useFakeTimers();
      const start = Date.now();
      const fetchMock = mockImport().mockImplementation(async () =>
        ok({ tableId: 't', status: Date.now() - start >= 90_000 ? 'DONE' : 'RUNNING' })
      );
      const pending = expect(upload()).resolves.toMatchObject({
        status: 'DONE',
        importPipelineId: 'import1',
        tableId: 't',
      });
      await vi.advanceTimersByTimeAsync(95_000);
      await pending;
      expect(
        fetchMock.mock.calls
          .slice(3)
          .every(([url, init]) => url.endsWith('/imports/import1') && init.method === 'GET')
      ).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });
    it('preserves the submitted import id at the deadline and never writes twice', async () => {
      vi.useFakeTimers();
      const fetchMock = mockImport().mockImplementation(async () => ok({ status: 'RUNNING' }));
      const pending = expect(upload()).rejects.toMatchObject({
        taskId: 'import1',
        operation: 'import',
        message: expect.stringContaining('taskId: import1'),
      });
      await vi.advanceTimersByTimeAsync(300_000);
      await pending;
      expect(
        fetchMock.mock.calls
          .filter(([, init]) => init.method !== 'GET')
          .map(([, init]) => init.method)
      ).toEqual(['POST', 'PUT', 'POST']);
      expect(fetchMock.mock.calls.length).toBeLessThan(110);
      expect(vi.getTimerCount()).toBe(0);
    });
    it('retains the task id if consecutive status requests individually time out', async () => {
      vi.useFakeTimers();
      const fetchMock = mockImport().mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          )
      );
      const pending = expect(upload()).rejects.toMatchObject({
        taskId: 'import1',
        operation: 'import',
      });
      await vi.advanceTimersByTimeAsync(125_000);
      await pending;
      expect(fetchMock.mock.calls.slice(3).map(([, init]) => init.method)).toEqual([
        'GET',
        'GET',
        'GET',
        'GET',
      ]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('bounds even a hung status body and aborts the request at the overall deadline', async () => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(ok({ taskId: 'export1', status: 'RUNNING' }))
        .mockResolvedValueOnce({ text: () => new Promise(() => {}) });
      vi.stubGlobal('fetch', fetchMock);
      const pending = expect(client().exportTableCsv('t')).rejects.toMatchObject({
        taskId: 'export1',
        operation: 'export',
      });
      await vi.advanceTimersByTimeAsync(300_000);
      await pending;
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });
    it.each([401, 403, 409])('stops immediately on HTTP %i during polling', async (status) => {
      const fetchMock = mockImport().mockResolvedValueOnce(new Response('denied', { status }));
      await expect(upload()).rejects.toMatchObject({ status });
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });
    it('does not retry a failed job', async () => {
      const fetchMock = mockImport().mockResolvedValueOnce(
        ok({ status: 'FAILED', errorMsg: 'job failed' })
      );
      await expect(upload()).rejects.toThrow('job failed');
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });
    it('does not poll a job already rejected on submission', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(ok({ status: 'FAILED', taskId: 'export1' }));
      vi.stubGlobal('fetch', fetchMock);
      await expect(client().exportTableCsv('t')).rejects.toThrow('Cloud export export1 failed');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  it('times out hung fetch requests', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });
    const pending = expect(client.listSpaces()).rejects.toThrow(
      'POST /api/personal/keys/token timed out after 30000ms'
    );

    await vi.advanceTimersByTimeAsync(30_000);
    await pending;
    expect(fetchMock).toHaveBeenCalledWith(
      'http://mock.local/api/personal/keys/token',
      expect.objectContaining({
        method: 'POST',
        signal: expect.any(Object),
      })
    );
  });

  it('waits for import pipeline status instead of table existence when replacing a table', async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const href = String(url);

      if (href.endsWith('/api/personal/keys/token')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'token-1' },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports/upload/url')) {
        return jsonResponse({
          success: true,
          data: {
            uploadPipelineId: 'upl-1',
            tableId: 'table-existing',
            uploadUrl: 'http://upload.local/csv',
          },
        });
      }

      if (href === 'http://upload.local/csv') {
        expect(init?.method).toBe('PUT');
        return new Response('', { status: 200 });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports') && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            pipelineId: 'upl-1',
            tableId: 'table-existing',
            status: 'SUBMITTED',
          },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports/upl-1')) {
        return jsonResponse({
          success: true,
          data: {
            pipelineId: 'upl-1',
            uploadPipelineId: 'upl-1',
            tableId: 'table-existing',
            status: 'DONE',
            table: {
              tableId: 'table-existing',
              tableName: 'Replaced Table',
              projectId: 'project-sales',
              rowCount: 1,
            },
          },
        });
      }

      throw new Error(`Unexpected fetch ${href}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });

    const result = await client.uploadCsv({
      writeMode: 'REPLACE',
      datasourceId: 'test-datasource',
      spaceId: 'space-growth',
      projectId: 'project-sales',
      tableId: 'table-existing',
      fileName: 'replace.csv',
      tableName: 'Replaced Table',
      csv: 'name\nAlice\n',
    });

    expect(result.status).toBe('DONE');
    expect(result.table?.tableName).toBe('Replaced Table');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://mock.local/api/personal/analysis/v1/imports/upl-1',
      expect.objectContaining({ method: 'GET' })
    );
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/spaces/'))).toBe(false);
  });

  it('does not fall back to listTables when a completed import omits table metadata', async () => {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const href = String(url);

      if (href.endsWith('/api/personal/keys/token')) {
        return jsonResponse({
          success: true,
          data: { accessToken: 'token-1' },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports/upload/url')) {
        return jsonResponse({
          success: true,
          data: {
            uploadPipelineId: 'upl-1',
            tableId: 'table-existing',
            uploadUrl: 'http://upload.local/csv',
          },
        });
      }

      if (href === 'http://upload.local/csv') {
        return new Response('', { status: 200 });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports') && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            pipelineId: 'upl-1',
            tableId: 'table-existing',
            status: 'SUBMITTED',
          },
        });
      }

      if (href.endsWith('/api/personal/analysis/v1/imports/upl-1')) {
        return jsonResponse({
          success: true,
          data: {
            pipelineId: 'upl-1',
            tableId: 'table-existing',
            status: 'DONE',
          },
        });
      }

      throw new Error(`Unexpected fetch ${href}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new PersonalAnalysisClient({
      apiOrigin: 'http://mock.local',
      apiKey: 'test-api-key',
    });

    const result = await client.uploadCsv({
      writeMode: 'REPLACE',
      datasourceId: 'test-datasource',
      spaceId: 'space-growth',
      projectId: 'project-sales',
      tableId: 'table-existing',
      fileName: 'replace.csv',
      tableName: 'Replaced Table',
      csv: 'name\nAlice\n',
    });

    expect(result.status).toBe('DONE');
    expect(result.table).toBeUndefined();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/spaces/'))).toBe(false);
  });
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
