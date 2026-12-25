import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSessionWorkspaceError, initializeWorkingDir } from '../src/main/app/workdir';
import type { DatabaseInstance } from '../src/main/db/database';
import { setSecretStore } from '../src/main/exec-guard/secret-store';
import { setupExecGuard } from '../src/main/exec-guard/setup';
import { redactOutput } from '../src/main/exec-guard/redact';
import {
  getMcpOAuthStore,
  prepareMcpOAuthSession,
  setMcpOAuthStore,
} from '../src/main/mcp/mcp-oauth';
import { setAppLocale } from '../src/main/utils/harness-messages';

vi.mock('../src/main/app/context', () => ({ appContext: {} }));
vi.mock('../src/main/app/events', () => ({ sendToRenderer: vi.fn() }));
vi.mock('../src/main/config/config-store', () => ({ configStore: { get: () => false } }));
vi.mock('../src/main/sandbox/sandbox-sync', () => ({ SandboxSync: {} }));
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn() }));
vi.mock('../src/main/exec-guard/sandbox', () => ({
  configureExecSandbox: vi.fn(),
  detectSandbox: () => 'none',
}));

const platform = process.platform;
let dir: string;
const setup = () => setupExecGuard({ userData: dir, appConfig: () => ({}) });
function usePlatform(value: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value });
}

beforeEach(() => {
  dir = fs.mkdtempSync(join(tmpdir(), 'startup-privacy-'));
  vi.spyOn(app, 'getPath').mockReturnValue(dir);
  vi.spyOn(safeStorage, 'isEncryptionAvailable').mockReturnValue(true);
  vi.spyOn(safeStorage, 'encryptString');
  vi.spyOn(safeStorage, 'decryptString');
  usePlatform('darwin');
});
afterEach(() => {
  usePlatform(platform);
  setSecretStore(null);
  setMcpOAuthStore(null);
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

function expectNoKeychain() {
  expect(safeStorage.isEncryptionAvailable).not.toHaveBeenCalled();
  expect(safeStorage.encryptString).not.toHaveBeenCalled();
  expect(safeStorage.decryptString).not.toHaveBeenCalled();
}

describe('macOS startup privacy', () => {
  it('ignores old encrypted stores even during redaction and MCP auto-connect without overwriting either file', async () => {
    const secrets = join(dir, 'secrets.json');
    const oauth = join(dir, 'mcp-oauth.json');
    const oldScripts = JSON.stringify({
      'script:a': { EXAMPLE: { value: 'v1:b2xk', updatedAt: 1 } },
    });
    const oldConnector = JSON.stringify({ demo: { tokens: { access_token: 'v1:b2xk' } } });
    fs.writeFileSync(secrets, oldScripts);
    fs.writeFileSync(oauth, oldConnector);
    const read = vi.spyOn(fs, 'readFileSync');
    const store = setup();
    expect(store.list('script:a')).toEqual([]);
    expect(redactOutput('ordinary log line')).toBe('ordinary log line');
    const { provider } = await prepareMcpOAuthSession({ serverId: 'demo', interactive: false });
    expect(provider.tokens()).toBeUndefined();
    store.set('script:a', 'EXAMPLE', 'temporary-example');
    provider.saveTokens({ access_token: 'temporary-example', token_type: 'Bearer' });
    expect(read.mock.calls.map(([file]) => file)).not.toContain(secrets);
    expect(read.mock.calls.map(([file]) => file)).not.toContain(oauth);
    expect(fs.readFileSync(secrets, 'utf8')).toBe(oldScripts);
    expect(fs.readFileSync(oauth, 'utf8')).toBe(oldConnector);
    expectNoKeychain();
  });

  it('keeps script and normalizer credentials usable and redacted only in this run', () => {
    const store = setup();
    store.set('script:a', 'EXAMPLE', 'temporary-first');
    store.set('normalizer:a', 'EXAMPLE', 'temporary-second');
    expect(store.env('script:a')).toEqual({ EXAMPLE: 'temporary-first' });
    expect(store.env('normalizer:a')).toEqual({ EXAMPLE: 'temporary-second' });
    expect(redactOutput('temporary-first temporary-second')).not.toContain('temporary-');
    store.delete('script:a', 'EXAMPLE');
    expect(store.list('script:a')).toEqual([]);
    expect(setup().allValues()).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual([]);
    expectNoKeychain();
  });

  it('keeps OAuth tokens, client secrets and verifier in memory until restart', () => {
    const store = getMcpOAuthStore();
    store.update('demo', {
      clientInformation: { client_id: 'demo', client_secret: 'temporary-client' },
      tokens: {
        token_type: 'Bearer',
        access_token: 'temporary-access',
        refresh_token: 'temporary-refresh',
      },
      codeVerifier: 'temporary-verifier',
    });
    expect(getMcpOAuthStore().allSecretValues().sort()).toEqual([
      'temporary-access',
      'temporary-client',
      'temporary-refresh',
      'temporary-verifier',
    ]);
    setMcpOAuthStore(null);
    expect(getMcpOAuthStore().read('demo')).toBeUndefined();
    expect(fs.readdirSync(dir)).toEqual([]);
    expectNoKeychain();
  });

  it('preserves the encrypted file path on other platforms', () => {
    usePlatform('linux');
    setup().set('script:a', 'EXAMPLE', 'temporary-first');
    getMcpOAuthStore().update('demo', { codeVerifier: 'temporary-verifier' });
    setMcpOAuthStore(null);
    expect(setup().env('script:a').EXAMPLE).toBe('temporary-first');
    expect(getMcpOAuthStore().read('demo')?.codeVerifier).toBe('temporary-verifier');
    expect(safeStorage.encryptString).toHaveBeenCalledTimes(2);
    expect(fs.readdirSync(dir).sort()).toEqual(['mcp-oauth.json', 'secrets.json']);
  });

  it('restores the latest project without probing Documents, validating only on use', () => {
    const cwd = join(dir, 'Documents', 'project');
    const db = {
      projects: {
        getAll: () => [
          { cwd: dir, updated_at: 1 },
          { cwd, updated_at: 2 },
          { cwd: join(dir, 'DefaultWorkingDir'), updated_at: 3 },
        ],
      },
    } as unknown as DatabaseInstance;
    const exists = vi.spyOn(fs, 'existsSync');
    const stat = vi.spyOn(fs, 'statSync');
    const list = vi.spyOn(fs, 'readdirSync');
    expect(initializeWorkingDir(db)).toBe(cwd);
    expect(exists).not.toHaveBeenCalled();
    expect(stat).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    setAppLocale('en');
    expect(getSessionWorkspaceError(cwd)).toMatch(/Cannot access/);
    usePlatform('linux');
    expect(initializeWorkingDir(db)).toBe(dir);
    usePlatform('darwin');
    fs.mkdirSync(cwd, { recursive: true });
    expect(getSessionWorkspaceError(cwd)).toBeNull();
    expect(getSessionWorkspaceError()).toBeNull();
    expect(initializeWorkingDir()).toBeNull();
  });
});
