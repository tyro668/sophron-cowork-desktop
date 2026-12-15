import { dirname, join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { sha256Hex, splitChunkRanges, type DeltaManifest } from './delta-format';
import { rawFsPromises as fsp } from './raw-fs';

const CHUNK_BRIDGE = 64 * 1024;
const MAX_RANGE_BYTES = 16 * 1024 * 1024;

export class DeltaUnavailable extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export interface StagedDeltaFile {
  path: string;
  size: number;
  sha256: string;
  executable: boolean;
}

export interface PreparedDelta {
  directory: string;
  version: string;
  platform: 'darwin' | 'win32';
  files: StagedDeltaFile[];
  manifest: DeltaManifest;
}

interface ChunkRange {
  start: number;
  end: number;
  ids: number[];
}

export function resolveInstalledRoot(platform: NodeJS.Platform, executable: string): string | null {
  if (platform === 'darwin') return resolve(dirname(executable), '../..');
  if (platform === 'win32') return dirname(executable);
  return null;
}

export function resolveDeltaPath(root: string, relativePath: string): string {
  const base = resolve(root);
  const target = resolve(base, ...relativePath.split('/'));
  if (target === base || !target.startsWith(base + sep))
    throw new Error('Update path escapes its directory');
  return target;
}

/** Runtime (Electron, Python, Node) must match the target exactly; otherwise use the full installer. */
export async function verifyRuntime(root: string, manifest: DeltaManifest): Promise<string | null> {
  for (const link of manifest.runtime.links) {
    try {
      if ((await fsp.readlink(resolveDeltaPath(root, link.path))) !== link.target)
        return `runtime link changed: ${link.path}`;
    } catch {
      return `runtime link missing: ${link.path}`;
    }
  }
  for (const file of manifest.runtime.files) {
    const target = resolveDeltaPath(root, file.path);
    let data: Buffer;
    try {
      if (!(await fsp.lstat(target)).isFile()) return `runtime file changed: ${file.path}`;
      data = await fsp.readFile(target);
    } catch {
      return `runtime file missing: ${file.path}`;
    }
    if (data.length !== file.size || sha256Hex(data) !== file.sha256)
      return `runtime file changed: ${file.path}`;
  }
  return null;
}

export async function verifyBusinessTree(root: string, manifest: DeltaManifest): Promise<void> {
  for (const file of manifest.business) {
    const data = await fsp.readFile(resolveDeltaPath(root, file.path)).catch(() => null);
    if (!data || data.length !== file.size || sha256Hex(data) !== file.sha256)
      throw new Error(`Business file verification failed: ${file.path}`);
  }
}

interface LocalChunk {
  path: string;
  offset: number;
  length: number;
}

async function scanLocalBusiness(root: string, manifest: DeltaManifest) {
  const unchanged = new Set<string>();
  const chunks = new Map<string, LocalChunk>();
  for (const file of manifest.business) {
    const target = resolveDeltaPath(root, file.path);
    let data: Buffer;
    try {
      if (!(await fsp.lstat(target)).isFile()) continue;
      data = await fsp.readFile(target);
    } catch {
      continue;
    }
    if (data.length === file.size && sha256Hex(data) === file.sha256) {
      unchanged.add(file.path);
      continue;
    }
    for (const range of splitChunkRanges(data)) {
      const part = data.subarray(range.offset, range.offset + range.length);
      const digest = sha256Hex(part);
      if (!chunks.has(digest))
        chunks.set(digest, { path: target, offset: range.offset, length: range.length });
    }
  }
  return { unchanged, chunks };
}

function planChunkRanges(
  manifest: DeltaManifest,
  localChunks: Map<string, LocalChunk>,
  unchanged: Set<string>
) {
  const needed = new Set<number>();
  for (const file of manifest.business) {
    if (unchanged.has(file.path)) continue;
    for (const id of file.chunks) needed.add(id);
  }
  const missing = [...needed]
    .map((id) => ({ chunk: manifest.chunks[id], id }))
    .filter(({ chunk }) => !localChunks.has(chunk.sha256))
    .sort((a, b) => a.chunk.offset - b.chunk.offset);
  const ranges: ChunkRange[] = [];
  for (const { chunk, id } of missing) {
    const start = chunk.offset;
    const end = chunk.offset + chunk.length - 1;
    const last = ranges[ranges.length - 1];
    if (
      last &&
      start - last.end - 1 <= CHUNK_BRIDGE &&
      Math.max(last.end, end) - last.start + 1 <= MAX_RANGE_BYTES
    ) {
      last.end = Math.max(last.end, end);
      last.ids.push(id);
    } else {
      ranges.push({ start, end, ids: [id] });
    }
  }
  return ranges;
}

export interface PrepareDeltaOptions {
  root: string;
  platform: 'darwin' | 'win32';
  arch: string;
  version: string;
  manifest: DeltaManifest;
  workDir: string;
  fetchRange: (start: number, end: number, timeoutMs: number) => Promise<Uint8Array>;
  progress: (patch: { transferred: number; total: number }) => void;
}

/**
 * Downloads only the missing content-defined chunks and rebuilds changed business files
 * into a staging directory. Runtime differences throw DeltaUnavailable so the caller can
 * use the full installer instead.
 */
export async function prepareDeltaUpdate(options: PrepareDeltaOptions): Promise<PreparedDelta> {
  const { manifest, root } = options;
  if (
    manifest.version !== options.version ||
    manifest.platform !== options.platform ||
    manifest.arch !== options.arch
  )
    throw new DeltaUnavailable('manifest does not match this build');
  const runtimeProblem = await verifyRuntime(root, manifest);
  if (runtimeProblem) throw new DeltaUnavailable(runtimeProblem);

  const local = await scanLocalBusiness(root, manifest);
  const ranges = planChunkRanges(manifest, local.chunks, local.unchanged);
  const total = ranges.reduce((sum, range) => sum + range.end - range.start + 1, 0);
  let transferred = 0;
  options.progress({ transferred, total });
  const downloaded = new Map<number, Buffer>();
  for (const range of ranges) {
    const bytes = Buffer.from(await options.fetchRange(range.start, range.end, 5 * 60 * 1000));
    if (bytes.length !== range.end - range.start + 1)
      throw new Error('Unexpected update range length');
    for (const id of range.ids) {
      const chunk = manifest.chunks[id];
      const compressed = bytes.subarray(
        chunk.offset - range.start,
        chunk.offset - range.start + chunk.length
      );
      let raw: Buffer;
      try {
        raw = gunzipSync(compressed);
      } catch {
        throw new Error('Invalid update chunk');
      }
      if (raw.length !== chunk.size || sha256Hex(raw) !== chunk.sha256)
        throw new Error('Update chunk checksum mismatch');
      downloaded.set(id, raw);
    }
    transferred += bytes.length;
    options.progress({ transferred, total: Math.max(total, transferred) });
  }

  const stageName = `${options.version}-${options.platform}-${options.arch}`;
  const stageRoot = join(options.workDir, stageName);
  // The staging directory belongs to the updater; drop previous attempts and stale versions.
  for (const entry of await fsp.readdir(options.workDir).catch(() => [] as string[])) {
    if (entry !== stageName)
      await fsp
        .rm(join(options.workDir, entry), { recursive: true, force: true })
        .catch(() => undefined);
  }
  await fsp.rm(stageRoot, { recursive: true, force: true });
  const payloadDir = join(stageRoot, 'payload');
  await fsp.mkdir(payloadDir, { recursive: true });
  const localFiles = new Map<string, Buffer>();
  const staged: StagedDeltaFile[] = [];
  for (const file of manifest.business) {
    if (local.unchanged.has(file.path)) continue;
    const parts: Buffer[] = [];
    for (const id of file.chunks) {
      let part = downloaded.get(id);
      if (!part) {
        const chunk = manifest.chunks[id];
        const source = local.chunks.get(chunk.sha256);
        if (!source) throw new Error('Missing update chunk');
        let data = localFiles.get(source.path);
        if (!data) {
          data = await fsp.readFile(source.path);
          localFiles.set(source.path, data);
        }
        part = data.subarray(source.offset, source.offset + source.length);
        if (part.length !== chunk.size || sha256Hex(part) !== chunk.sha256)
          throw new Error('Local update chunk changed');
      }
      parts.push(part);
    }
    const data = Buffer.concat(parts);
    if (data.length !== file.size || sha256Hex(data) !== file.sha256)
      throw new Error('Rebuilt business file checksum mismatch');
    const target = resolveDeltaPath(payloadDir, file.path);
    await fsp.mkdir(dirname(target), { recursive: true });
    await fsp.writeFile(target, data, { mode: file.executable ? 0o755 : 0o644 });
    if (file.executable) await fsp.chmod(target, 0o755).catch(() => undefined);
    staged.push({
      path: file.path,
      size: file.size,
      sha256: file.sha256,
      executable: file.executable,
    });
  }
  return {
    directory: payloadDir,
    version: options.version,
    platform: options.platform,
    files: staged,
    manifest,
  };
}

export async function verifyPreparedDelta(prepared: PreparedDelta): Promise<void> {
  const expected = new Map(prepared.manifest.business.map((file) => [file.path, file] as const));
  for (const staged of prepared.files) {
    const file = expected.get(staged.path);
    if (!file || file.sha256 !== staged.sha256 || file.size !== staged.size)
      throw new Error('Unexpected staged update file');
    const data = await fsp
      .readFile(resolveDeltaPath(prepared.directory, staged.path))
      .catch(() => null);
    if (!data || data.length !== file.size || sha256Hex(data) !== file.sha256)
      throw new Error('Staged update file checksum mismatch');
  }
}
