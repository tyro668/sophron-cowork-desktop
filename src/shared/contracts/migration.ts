export interface LibraryProfile {
  id: string;
  name: string;
  paused: MigrationService[];
}

export type MigrationService = 'automation' | 'connections' | 'gateway';

export interface MigrationCounts {
  projects: number;
  sessions: number;
  rawTables: number;
  results: number;
  pipelines: number;
  automations: number;
  enabled: number;
  sources: number;
  scripts: number;
  devices: number;
}

export interface MigrationOverview {
  libraries: LibraryProfile[];
  current: string;
  counts: MigrationCounts;
}

export interface MigrationPreview {
  ticket: string;
  created: number;
  platform: string;
  version: string;
  bytes: number;
  counts: MigrationCounts;
  existingId?: string;
  unresolved: number;
}

export type MigrationError = 'busy' | 'invalid' | 'incompatible' | 'space' | 'expired' | 'failed';

export type MigrationResult<T> =
  { ok: true; value: T } | { ok: false; error: MigrationError | 'cancelled' };

export interface SourceMatch {
  id: string;
  from: string;
  to?: string;
  status: 'matched' | 'missing' | 'conflict' | 'current';
}

export interface SourceMapping {
  ticket: string;
  directory: string;
  matches: SourceMatch[];
}

export interface MigrationApi {
  matchSources: () => Promise<MigrationResult<SourceMapping>>;
  remapSources: (ticket: string) => Promise<MigrationResult<void>>;
  overview: () => Promise<MigrationResult<MigrationOverview>>;
  exportLibrary: () => Promise<MigrationResult<{ code: string; counts: MigrationCounts }>>;
  preview: (code: string) => Promise<MigrationResult<MigrationPreview>>;
  cancel: (ticket: string) => Promise<MigrationResult<void>>;
  restore: (ticket: string, name: string) => Promise<MigrationResult<void>>;
  switchLibrary: (id: string) => Promise<MigrationResult<void>>;
  activate: (service: MigrationService) => Promise<MigrationResult<void>>;
}
