import { describe, expect, it } from 'vitest';
import {
  getPersonalAnalysisErrorMessage,
  isPersonalAnalysisServerError,
  PersonalAnalysisTaskTimeoutError,
} from '../src/shared/personal-analysis';
const t = (key: string) => key;
describe('cloud authorization error messages', () => {
  it('preserves only a safe task id across IPC without disconnecting a slow account', () => {
    const timeout = new PersonalAnalysisTaskTimeoutError('import', 'task-1_a');
    const message = `IPC: [RUN_FAILED] ${timeout.message}`;
    expect(getPersonalAnalysisErrorMessage(message, t)).toBe('analysisSpace.taskTimeout task-1_a');
    expect(isPersonalAnalysisServerError(message)).toBe(false);
    expect(
      getPersonalAnalysisErrorMessage(
        new PersonalAnalysisTaskTimeoutError('export', 'https://example.org/?private'),
        t
      )
    ).toBe('analysisSpace.errorTimeout');
  });
  it.each([
    ['fetch failed', 'analysisSpace.errorNetwork'],
    ['request timed out', 'analysisSpace.errorTimeout'],
    [
      '[RESOURCE_NOT_FOUND] Request failed: HTTP 404 /private?apiKey=secret',
      'analysisSpace.cloudMissing',
    ],
    ['Error invoking remote method with secret', 'analysisSpace.errorUnknown'],
    ['HTTP 403', 'analysisSpace.errorPermission'],
  ])('reports the failure class without IPC details: %s', (message, key) => {
    expect(getPersonalAnalysisErrorMessage(new Error(message), t)).toBe(key);
  });
  it.each(['POST /api/personal/keys/token failed: HTTP 503'])(
    'identifies server outages: %s',
    (message) => {
      expect(getPersonalAnalysisErrorMessage(new Error(message), t)).toBe(
        'analysisSpace.serverUnavailable'
      );
    }
  );
  it.each([
    'HTTP 401 unauthorized',
    'HTTP 200 61311002 token 无效',
    'Please sign in before accessing cloud analysis',
    'Refresh token 无效',
  ])('does not ask account users to configure an API key: %s', (message) => {
    expect(getPersonalAnalysisErrorMessage(new Error(message), t)).toBe('analysisSpace.errorAuth');
  });
  it.each([
    'API Key 无效或已过期',
    'POST /api/personal/keys/token failed: HTTP 401',
    'Cloud Space apiKey is not configured',
  ])('identifies API key failures: %s', (message) => {
    expect(getPersonalAnalysisErrorMessage(new Error(message), t)).toBe(
      'analysisSpace.errorApiKey'
    );
  });
});
