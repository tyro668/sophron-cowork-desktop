import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { shell } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopAuthService } from '../src/main/auth/desktop-auth-service';
import {
  resolveDesktopAuthOrigin,
  resolveDesktopLlmBaseUrl,
  resolveMetisOrigin,
} from '../src/main/config/desktop-auth-config';
import { AnalysisSpaceCommandService } from '../src/main/data/analysis-space-command-service';
import type { DataPipelineStore } from '../src/main/data/data-pipeline-store';

const { sessions } = vi.hoisted(() => ({ sessions: new Map<string, unknown>() }));
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn() }));
vi.mock('../src/main/utils/store-encryption', () => ({
  createEncryptedStoreWithKeyRotation: ({
    storeOptions: { name },
  }: {
    storeOptions: { name: string };
  }) => ({
    get: () => sessions.get(name),
    set: (_key: string, value: unknown) => sessions.set(name, value),
  }),
}));

const origin = 'https://metis.example';
const auth = `${origin}/api/desktop/auth`;
const scope = 'profile read write';
const user = { userId: 'alice', username: 'alice' };
const reply = (data: unknown) => Response.json({ success: true, data });
const me = { user, scope, clientId: 'sophorn-desktop' };
const token = { user, accessToken: 'data-only', refreshToken: 'first', expiresIn: 3600 };
const loopback = globalThis.fetch;
function fixture() {
  vi.stubEnv('SOPHRON_METIS_ORIGIN', `${origin}/`);
  vi.stubEnv('SOPHRON_DESKTOP_AUTH_ORIGIN', 'https://models.example');
  const service = new DesktopAuthService(resolveDesktopAuthOrigin, resolveMetisOrigin);
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  // Replace the authorization page and remote origin, but exercise the real callback server.
  const open = vi.spyOn(shell, 'openExternal').mockImplementation(async (link) => {
    const params = new URL(link).searchParams;
    const callback = new URL(params.get('redirectUri')!);
    expect(callback.href).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    callback.searchParams.set('code', 'one-time-code');
    callback.searchParams.set('state', params.get('state')!);
    const result = await loopback(callback, { redirect: 'error' });
    await result.text();
    expect(result.status).toBe(200);
  });
  return { service, open, request };
}

// Keep the actual HTTP listener and let the test decide when the browser returns.
async function pendingLogin(metis = true) {
  const { service, request, open } = fixture();
  if (!metis) vi.stubEnv('SOPHRON_METIS_ORIGIN', '');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const complete = open.getMockImplementation()!;
  const opened = new Promise<string>((resolve) => {
    open.mockImplementationOnce(async (url) => resolve(url));
  });
  const login = service.login();
  const link = await opened;
  return { service, request, login, link, complete: () => complete(link) };
}

afterEach(() => {
  vi.useRealTimers();
  sessions.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Metis desktop data account', () => {
  it('accepts a real callback after a slow enterprise sign-in without retrying the exchange', async () => {
    const { request, login, complete } = await pendingLogin();
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    const outcome = login.catch(() => null);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(request).not.toHaveBeenCalled();
    await complete();
    expect(await outcome).toMatchObject({ authenticated: true, dataOnly: true });
    expect(request.mock.calls.map(([url]) => url)).toEqual([`${auth}/token`, `${auth}/me`]);
  });

  it.each([
    { metis: true, minutes: 10 },
    { metis: false, minutes: 2 },
  ])('closes the listener after $minutes minutes (Metis: $metis)', async ({ metis, minutes }) => {
    const { request, login, link } = await pendingLogin(metis);
    const failed = vi.fn();
    const outcome = login.catch(failed);
    await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await outcome;
    expect(failed).toHaveBeenCalledWith(new Error('Login timed out'));
    const callback = new URL(link).searchParams.get('redirectUri')!;
    await expect(loopback(callback)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    expect(sessions.size).toBe(0);
  });

  it('still cancels immediately after two minutes and requires a fresh authorization', async () => {
    const { request, login, service, link, complete } = await pendingLogin();
    const outcome = login.catch((error: Error) => error);
    await vi.advanceTimersByTimeAsync(130_000);
    service.cancelLogin();
    expect(await outcome).toEqual(new Error('Login cancelled'));
    await expect(complete()).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    expect((await service.login()).authenticated).toBe(true);
    const retry = vi.mocked(shell.openExternal).mock.calls[1][0];
    for (const param of ['state', 'codeChallenge']) {
      expect(new URL(retry).searchParams.get(param)).not.toBe(
        new URL(link).searchParams.get(param)
      );
    }
  });

  it('binds the code, uses the desktop bearer, rotates on 401 and logs out without AI calls', async () => {
    const { service, open, request } = fixture();
    request
      .mockResolvedValueOnce(reply(token))
      .mockResolvedValueOnce(
        reply({ ...me, user: { ...user, remainingCredits: 12, accessToken: 'untrusted' } })
      );
    const status = await service.login();
    expect(status).toMatchObject({ authenticated: true, dataOnly: true, apiOrigin: origin });
    expect(status.user).toEqual(user);
    expect(JSON.stringify(status)).not.toMatch(
      /accessToken|refreshToken|data-only|remainingCredits/
    );
    const url = new URL(open.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe(`${auth}/authorize`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      clientId: me.clientId,
      scope,
      codeChallengeMethod: 'S256',
    });
    expect(url.searchParams.has('codeVerifier')).toBe(false);
    const grant = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(grant).toMatchObject({
      grantType: 'authorization_code',
      clientId: me.clientId,
      redirectUri: url.searchParams.get('redirectUri'),
      code: 'one-time-code',
    });
    expect(grant.codeVerifier).toMatch(/^[\w-]{43}$/);
    expect(createHash('sha256').update(grant.codeVerifier).digest('base64url')).toBe(
      url.searchParams.get('codeChallenge')
    );
    expect(resolveDesktopLlmBaseUrl()).toBe('https://models.example/api/llm/v1');
    await expect(service.requireLlmAccessToken()).rejects.toThrow(/Metis/);
    await expect(service.requireAccessToken()).rejects.toThrow(/Metis/);
    await expect(service.getAiCredits()).rejects.toThrow(/Metis/);
    await expect(service.getAiCreditUsage()).rejects.toThrow(/Metis/);
    expect(await service.getAccessToken()).toBeNull();
    expect(await service.listLlmModels()).toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);

    const data = new AnalysisSpaceCommandService(
      {} as DataPipelineStore,
      () => ({ apiOrigin: '', apiKey: '', updatedAt: 0 }),
      {
        createRawTable: vi.fn(),
        getPersonalAnalysisConnection: (rejected) =>
          service.getPersonalAnalysisConnection(rejected),
      }
    );
    request
      .mockResolvedValueOnce(Response.json({ success: false }, { status: 401 }))
      .mockResolvedValueOnce(reply({ ...token, accessToken: 'rotated', refreshToken: 'second' }))
      .mockResolvedValueOnce(reply([{ spaceId: 's' }]))
      .mockResolvedValueOnce(reply(me))
      .mockResolvedValueOnce(reply({}));
    expect(await data.listCloudSpaces({ connectionMode: 'account', apiOrigin: origin })).toEqual({
      spaces: [{ spaceId: 's' }],
    });
    expect((await service.getStatus()).authenticated).toBe(true);
    expect((await service.logout()).authenticated).toBe(false);
    expect(await service.getPersonalAnalysisConnection()).toBeNull();
    const spaces = `${origin}/api/personal/analysis/v1/spaces`;
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      `${auth}/token`,
      `${auth}/me`,
      spaces,
      `${auth}/token`,
      spaces,
      `${auth}/me`,
      `${auth}/logout`,
    ]);
    expect(
      request.mock.calls.map(([, options]) => new Headers(options?.headers).get('Authorization'))
    ).toEqual([
      null,
      'Bearer data-only',
      'Bearer data-only',
      null,
      'Bearer rotated',
      'Bearer rotated',
      'Bearer rotated',
    ]);
    expect(request.mock.calls.every(([, options]) => options?.redirect === 'error')).toBe(true);
    expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({
      grantType: 'refresh_token',
      refreshToken: 'first',
      clientId: me.clientId,
    });
    expect(JSON.parse(String(request.mock.calls[6][1]?.body))).toEqual({ refreshToken: 'second' });
  });

  it.each([
    { scope: '' },
    { scope: 'read profile' },
    { scope: scope + ' ai' },
    { clientId: 'elsewhere' },
    { user: { userId: 'bob' } },
  ])('rejects invalid identity or scope before persisting: %o', async (override) => {
    const { service, request } = fixture();
    request
      .mockResolvedValueOnce(reply(token))
      .mockResolvedValueOnce(reply({ ...me, ...override }));
    await expect(service.login()).rejects.toThrow(/Metis/);
    expect(await service.getPersonalAnalysisConnection()).toBeNull();
    expect(sessions.size).toBe(0);
  });

  it('blocks built-in runtime and probe authentication without changing third-party credentials', async () => {
    const { service, request } = fixture();
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    await service.login();
    vi.doMock('../src/main/app/context', () => ({ desktopAuthService: service }));
    vi.doMock('../src/main/config/config-store', () => ({ configStore: {} }));
    try {
      const { withSophronRuntimeAuth, resolveApiTestInputForAuth } =
        await import('../src/main/app/runtime-config');
      const config = {
        provider: 'openai',
        apiKey: 'independent-model-key',
        baseUrl: 'https://models.example/v1',
        customProtocol: 'openai',
        model: 'demo',
        enableThinking: false,
        thinkingLevel: 'medium',
      } as const;
      expect(await withSophronRuntimeAuth(config)).toBe(config);
      expect(await resolveApiTestInputForAuth(config)).toBe(config);
      const builtin = { ...config, provider: 'sophron', apiKey: '' } as const;
      await expect(withSophronRuntimeAuth(builtin)).rejects.toThrow(/Metis/);
      await expect(resolveApiTestInputForAuth(builtin)).rejects.toThrow(/Metis/);
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      vi.doUnmock('../src/main/app/context');
      vi.doUnmock('../src/main/config/config-store');
    }
  });

  it.each([{ user: { userId: 'bob' } }, { scope: scope + ' ai' }, { tokenType: 'Basic' }])(
    'clears an invalid rotated data grant: %o',
    async (change) => {
      const { service, request } = fixture();
      request
        .mockResolvedValueOnce(reply(token))
        .mockResolvedValueOnce(reply(me))
        .mockResolvedValueOnce(reply({ ...token, ...change, accessToken: 'rotated' }));
      await service.login();
      await expect(service.getPersonalAnalysisConnection(token.accessToken)).rejects.toThrow(
        /Metis/
      );
      expect(await service.getPersonalAnalysisConnection()).toBeNull();
    }
  );

  it('leaves the built-in scope requirement in place outside Metis', async () => {
    const { service, open, request } = fixture();
    vi.stubEnv('SOPHRON_METIS_ORIGIN', '');
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    const status = await service.login();
    expect(status.authenticated).toBe(false);
    expect(status.error).toMatch(/missing AI scope/);
    expect(new URL(open.mock.calls[0][0]).searchParams.get('scope')).toBe(scope + ' ai');
    expect(await service.getPersonalAnalysisConnection()).toBeNull();
  });

  it('isolates the original account and every Metis origin across instances', async () => {
    const { service, request } = fixture();
    sessions.set('desktop-auth', {
      ...token,
      apiOrigin: 'https://models.example',
      accessToken: 'original',
    });
    expect((await service.getStatus()).authenticated).toBe(false);
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    await service.login();
    const load = () => new DesktopAuthService(resolveDesktopAuthOrigin, resolveMetisOrigin);
    expect((await load().getPersonalAnalysisConnection())?.apiOrigin).toBe(origin);
    vi.stubEnv('SOPHRON_METIS_ORIGIN', 'https://other.example');
    expect(await load().getPersonalAnalysisConnection()).toBeNull();
    vi.stubEnv('SOPHRON_METIS_ORIGIN', '');
    expect(await load().requireLlmAccessToken()).toBe('original');
    await expect(service.requireLlmAccessToken()).rejects.toThrow(/Metis/);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('rejects a late /me response after cancelling sign-in', async () => {
    const { service, request } = fixture();
    request.mockResolvedValueOnce(reply(token)).mockImplementationOnce(async () => {
      service.cancelLogin();
      return reply(me);
    });
    await expect(service.login()).rejects.toThrow(/cancelled/);
    expect(sessions.size).toBe(0);
  });

  it('does not forward the authorization code or verifier on a real HTTP redirect', async () => {
    const requests: string[] = [];
    const server = createServer((req, res) => {
      requests.push(req.url!);
      req.resume();
      if (req.url === '/api/desktop/auth/token') {
        res.writeHead(307, { Location: '/api/llm/v1' });
      }
      res.end();
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing local port');
      const { service } = fixture();
      vi.unstubAllGlobals();
      vi.stubEnv('SOPHRON_METIS_ORIGIN', `http://127.0.0.1:${address.port}`);
      await expect(service.login()).rejects.toThrow();
      expect(requests).toEqual(['/api/desktop/auth/token']);
      expect(await service.getPersonalAnalysisConnection()).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('does not restore an account whose saved origin differs from the active Metis origin', async () => {
    const { service, request } = fixture();
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    await service.login();
    const [key] = sessions.keys();
    sessions.set(key, { ...token, apiOrigin: 'https://another.example' });
    expect(await service.getPersonalAnalysisConnection()).toBeNull();
    expect((await service.getStatus()).authenticated).toBe(false);
    await service.logout();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('accepts a loopback origin without probing a mock service', async () => {
    const { service, request } = fixture();
    vi.stubEnv('VITE_DEV_SERVER_URL', 'http://localhost:5173');
    vi.stubEnv('SOPHRON_METIS_ORIGIN', 'http://127.0.0.1:3000/');
    request.mockResolvedValueOnce(reply(token)).mockResolvedValueOnce(reply(me));
    expect((await service.login()).apiOrigin).toBe('http://127.0.0.1:3000');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    'https://user@example.org',
    'http://metis.example',
    'https://metis.example/api',
    'https://metis.example/?a=1',
    'not-a-url',
  ])('rejects invalid origins without falling back: %s', async (value) => {
    const { service, request, open } = fixture();
    vi.stubEnv('SOPHRON_METIS_ORIGIN', value);
    await expect(service.login()).rejects.toThrow(/SOPHRON_METIS_ORIGIN/);
    expect(request).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
