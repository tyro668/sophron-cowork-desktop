import type { TFunction } from 'i18next';
import type { CoreMemoryEntry, MemoryEvidenceRef, ProjectMemoryEntry } from '../../../types';
import { formatAppDateTime } from '../../../utils/i18n-format';

export type ManagedMemoryEntry = CoreMemoryEntry | ProjectMemoryEntry;
export type MemoryTab = 'all' | 'core' | 'project';
export type ConfidenceLevel = 'high' | 'medium' | 'pending';

export interface MemoryRecord {
  id: string;
  kind: 'core' | 'project';
  title: string;
  category: string;
  summary: string;
  confidence: number;
  sourceLabel?: string;
  evidence: MemoryEvidenceRef[];
  raw: ManagedMemoryEntry;
}

export function isRecordConfirmable(record: MemoryRecord): boolean {
  return getConfidenceLevel(record.confidence) === 'pending' || record.raw.status === 'pending';
}

export function toMemoryRecord(entry: ManagedMemoryEntry, t: TFunction): MemoryRecord {
  const isCore = 'combinedKey' in entry;
  const kind = isCore ? 'core' : 'project';
  const category = isCore ? coreCategory(entry.category, t) : t('memory.projectPrefix');

  return {
    id: `${kind}:${isCore ? entry.combinedKey : entry.id}`,
    kind,
    title: entry.key || (isCore ? entry.combinedKey : entry.id),
    category,
    summary: entry.value,
    confidence: normalizeConfidence(entry.confidence),
    sourceLabel: isCore ? entry.combinedKey : entry.workspaceLabel || entry.workspaceKey,
    evidence: entry.evidence || [],
    raw: entry,
  };
}

function coreCategory(category: CoreMemoryEntry['category'], t: TFunction): string {
  switch (category) {
    case 'skills':
      return t('memory.categorySkills');
    case 'preferences':
      return t('memory.categoryPreferences');
    case 'identity':
      return t('memory.categoryIdentity');
    case 'interests':
      return t('memory.categoryInterests');
    default:
      return '';
  }
}

function normalizeConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value > 1) return Math.min(1, value / 100);
  return Math.min(1, Math.max(0, value));
}

export function getConfidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 0.82) return 'high';
  if (confidence >= 0.65) return 'medium';
  return 'pending';
}

export function getConfidenceLevelLabel(level: ConfidenceLevel, t: TFunction): string {
  if (level === 'high') return t('memory.confidenceHigh');
  if (level === 'medium') return t('memory.confidenceMedium');
  return t('memory.confidencePending');
}

export function getEntryTime(entry: ManagedMemoryEntry): number {
  const updatedAt = Date.parse(entry.updatedAt);
  if (Number.isFinite(updatedAt)) return updatedAt;
  const createdAt = Date.parse(entry.createdAt);
  return Number.isFinite(createdAt) ? createdAt : 0;
}

export function formatMemoryDate(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  return formatAppDateTime(date);
}
