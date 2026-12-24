import type { PersonalAnalysisConfig } from './personal-analysis-types';

export const MAX_CLOUD_UPLOAD_BYTES = 20 * 1024 * 1024;

export const EMPTY_PERSONAL_ANALYSIS_CONFIG: PersonalAnalysisConfig = {
  apiOrigin: '',
  apiKey: '',
};

type Translate = (key: string) => string;

export function normalizePersonalAnalysisApiOrigin(value: string | undefined): string {
  return (value?.trim() || '').replace(/\/+$/, '');
}

export function validatePersonalAnalysisConnection(
  form: PersonalAnalysisConfig,
  t: Translate
): {
  error: string | null;
  connection: Pick<PersonalAnalysisConfig, 'apiOrigin' | 'apiKey'> | null;
} {
  const apiOrigin = normalizePersonalAnalysisApiOrigin(form.apiOrigin);
  const apiKey = form.apiKey.trim();

  if (!apiOrigin || !apiKey) {
    return {
      error: t('personalAnalysis.connectionMissingShort'),
      connection: null,
    };
  }

  try {
    const parsed = new URL(apiOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        error: t('personalAnalysis.invalidApiOriginProtocol'),
        connection: null,
      };
    }
  } catch {
    return {
      error: t('personalAnalysis.invalidApiOrigin'),
      connection: null,
    };
  }

  if (/^x-api-key\s*:/i.test(apiKey)) {
    return {
      error: t('personalAnalysis.apiKeyHeaderPrefixError'),
      connection: null,
    };
  }

  return {
    error: null,
    connection: { apiOrigin, apiKey },
  };
}

export class PersonalAnalysisTaskTimeoutError extends Error {
  constructor(
    readonly operation: 'export' | 'import',
    readonly taskId: string
  ) {
    super(
      `Timed out waiting for cloud ${operation} (taskId: ${taskId}). Check the existing task before resubmitting.`
    );
    this.name = 'PersonalAnalysisTaskTimeoutError';
  }
}

// Electron IPC may only preserve the error message. Never display a raw server response or a URL.
const TASK_TIMEOUT =
  /Timed out waiting for cloud (?:export|import) \(taskId: ([a-zA-Z0-9_-]{1,128})\)/;

export function getPersonalAnalysisErrorMessage(error: unknown, t: Translate): string {
  const message = error instanceof Error ? error.message : String(error);
  const taskId = TASK_TIMEOUT.exec(message)?.[1];
  if (taskId) return `${t('analysisSpace.taskTimeout')} ${taskId}`;
  const normalized = message.toLowerCase();
  if (normalized.includes('cloud_save_exists')) return t('analysisSpace.saveExists');
  if (normalized.includes('cloud_save_failed')) return t('analysisSpace.saveFailed');
  if (normalized.includes('cloud_csv_encoding')) return t('analysisSpace.csvEncoding');
  if (normalized.includes('cloud_publication_unconfirmed'))
    return t('analysisSpace.checkPublication');
  if (message.includes('LOCAL_ANALYSIS_SERVICE_MISMATCH'))
    return t('analysisSpace.localServiceMismatch');
  if (/invalid json response|expected json/i.test(message)) return t('analysisSpace.cloudFormat');
  if (/HTTP\s+404\b|\[RESOURCE_NOT_FOUND\]/i.test(message)) return t('analysisSpace.cloudMissing');
  if (/HTTP\s+5\d\d/i.test(message)) return t('analysisSpace.serverUnavailable');

  if (normalized.includes('timeout') || normalized.includes('timed out')) {
    return t('analysisSpace.errorTimeout');
  }

  if (
    normalized.includes('api key') ||
    normalized.includes('apikey') ||
    normalized.includes('/api/personal/keys/token')
  ) {
    return t('analysisSpace.errorApiKey');
  }

  if (
    normalized.includes('401') ||
    normalized.includes('unauthorized') ||
    normalized.includes('61311002') ||
    normalized.includes('invalid_grant') ||
    normalized.includes('please sign in') ||
    normalized.includes('refresh token')
  ) {
    return t('analysisSpace.errorAuth');
  }

  if (normalized.includes('403') || normalized.includes('forbidden')) {
    return t('analysisSpace.errorPermission');
  }

  if (
    isPersonalAnalysisServerError(error) ||
    normalized.includes('network') ||
    normalized.includes('econnrefused') ||
    normalized.includes('enotfound') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('fetch failed')
  ) {
    return t('analysisSpace.errorNetwork');
  }

  return t('analysisSpace.errorUnknown');
}

export function hasPersonalAnalysisConnection(
  config: PersonalAnalysisConfig | null | undefined
): boolean {
  return Boolean(
    config?.apiOrigin?.trim() && config.apiKey?.trim() && config.connectionStatus !== 'disconnected'
  );
}

export function isPersonalAnalysisServerError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (TASK_TIMEOUT.test(message)) return false;
  return /HTTP\s+5\d\d|network|econnrefused|econnreset|enotfound|ehostunreach|failed to fetch|fetch failed|timeout|timed out|load failed/i.test(
    message
  );
}
