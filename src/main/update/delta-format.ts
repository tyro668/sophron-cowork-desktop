import { createHash } from 'node:crypto';

/**
 * Incremental update manifest shared by the release builder and the updater.
 * The installed application is split into two blocks:
 * - runtime: Electron, Python and Node
 * - business: application code, bundled modules, resources and other assets
 * Only the business block is patched. A changed runtime falls back to the full installer.
 */
export const DELTA_FORMAT = 1;
export const CHUNK_MIN = 16 * 1024;
export const CHUNK_MAX = 256 * 1024;
const CHUNK_MASK = 0xffff;
const SHA256 = /^[a-f0-9]{64}$/;
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+$/;

export interface DeltaChunk {
  sha256: string;
  size: number;
  offset: number;
  length: number;
}

export interface DeltaBusinessFile {
  path: string;
  size: number;
  sha256: string;
  executable: boolean;
  chunks: number[];
}

export interface DeltaRuntimeFile {
  path: string;
  size: number;
  sha256: string;
}

export interface DeltaRuntimeLink {
  path: string;
  target: string;
}

export interface DeltaManifest {
  format: typeof DELTA_FORMAT;
  version: string;
  platform: 'darwin' | 'win32';
  arch: string;
  runtime: { files: DeltaRuntimeFile[]; links: DeltaRuntimeLink[] };
  business: DeltaBusinessFile[];
  chunks: DeltaChunk[];
}

function gearTable(): Uint32Array {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let i = 0; i < table.length; i++) {
    state = (state + 0x9e3779b9) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b) >>> 0;
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35) >>> 0;
    table[i] = (value ^ (value >>> 16)) >>> 0;
  }
  return table;
}

const GEAR = gearTable();

export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Content-defined chunk boundaries (gear hash). Unchanged regions keep the same
 * boundaries after edits elsewhere in the file, so only nearby chunks differ.
 */
export function splitChunkRanges(data: Buffer): Array<{ offset: number; length: number }> {
  const ranges: Array<{ offset: number; length: number }> = [];
  let start = 0;
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = (((hash << 1) >>> 0) + GEAR[data[i]]) >>> 0;
    const length = i - start + 1;
    if (length >= CHUNK_MAX || (length >= CHUNK_MIN && (hash & CHUNK_MASK) === 0)) {
      ranges.push({ offset: start, length });
      start = i + 1;
      hash = 0;
    }
  }
  if (start < data.length) ranges.push({ offset: start, length: data.length - start });
  return ranges;
}

export function isSafeRelativePath(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 1024) return false;
  return value
    .split('/')
    .every((part) => part !== '' && part !== '.' && part !== '..' && !/[\\:\0]/.test(part));
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSha(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}

/** Validate everything that comes from the downloaded manifest before using paths or sizes. */
export function parseDeltaManifest(value: unknown): DeltaManifest {
  if (!value || typeof value !== 'object') throw new Error('Invalid update manifest');
  const raw = value as Record<string, unknown>;
  if (
    raw.format !== DELTA_FORMAT ||
    typeof raw.version !== 'string' ||
    !VERSION.test(raw.version) ||
    (raw.platform !== 'darwin' && raw.platform !== 'win32') ||
    typeof raw.arch !== 'string' ||
    !Array.isArray(raw.chunks) ||
    !Array.isArray(raw.business) ||
    !raw.runtime ||
    typeof raw.runtime !== 'object'
  )
    throw new Error('Invalid update manifest');

  const runtime = raw.runtime as Record<string, unknown>;
  if (!Array.isArray(runtime.files) || !Array.isArray(runtime.links))
    throw new Error('Invalid update manifest');

  const chunks: DeltaChunk[] = raw.chunks.map((item) => {
    const chunk = item as Record<string, unknown>;
    if (
      !chunk ||
      typeof chunk !== 'object' ||
      !isSha(chunk.sha256) ||
      !isCount(chunk.size) ||
      chunk.size === 0 ||
      chunk.size > CHUNK_MAX ||
      !isCount(chunk.offset) ||
      !isCount(chunk.length) ||
      chunk.length === 0
    )
      throw new Error('Invalid update chunk');
    return {
      sha256: chunk.sha256,
      size: chunk.size,
      offset: chunk.offset,
      length: chunk.length,
    };
  });

  const business: DeltaBusinessFile[] = raw.business.map((item) => {
    const file = item as Record<string, unknown>;
    if (
      !file ||
      typeof file !== 'object' ||
      !isSafeRelativePath(file.path) ||
      !isCount(file.size) ||
      !isSha(file.sha256) ||
      typeof file.executable !== 'boolean' ||
      !Array.isArray(file.chunks) ||
      file.chunks.some((id) => !isCount(id) || id >= chunks.length)
    )
      throw new Error('Invalid update file');
    let size = 0;
    for (const id of file.chunks as number[]) size += chunks[id].size;
    if (size !== file.size) throw new Error('Update file chunks do not match its size');
    return {
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      executable: file.executable,
      chunks: file.chunks as number[],
    };
  });

  const files: DeltaRuntimeFile[] = runtime.files.map((item) => {
    const file = item as Record<string, unknown>;
    if (
      !file ||
      typeof file !== 'object' ||
      !isSafeRelativePath(file.path) ||
      !isCount(file.size) ||
      !isSha(file.sha256)
    )
      throw new Error('Invalid runtime file');
    return { path: file.path, size: file.size, sha256: file.sha256 };
  });

  const links: DeltaRuntimeLink[] = runtime.links.map((item) => {
    const link = item as Record<string, unknown>;
    if (
      !link ||
      typeof link !== 'object' ||
      !isSafeRelativePath(link.path) ||
      typeof link.target !== 'string' ||
      !link.target ||
      link.target.includes('\0')
    )
      throw new Error('Invalid runtime link');
    return { path: link.path, target: link.target };
  });

  return {
    format: DELTA_FORMAT,
    version: raw.version,
    platform: raw.platform,
    arch: raw.arch,
    runtime: { files, links },
    business,
    chunks,
  };
}
