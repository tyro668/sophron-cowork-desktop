import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  DELTA_FORMAT,
  parseDeltaManifest,
  sha256Hex,
  splitChunkRanges,
  type DeltaBusinessFile,
  type DeltaChunk,
  type DeltaManifest,
  type DeltaRuntimeFile,
  type DeltaRuntimeLink,
} from '../../src/main/update/delta-format';

export interface BuildDeltaOptions {
  root: string;
  platform: 'darwin' | 'win32';
  arch: string;
  version: string;
  productName: string;
  /** e.g. sophron-cn-10.1.5-mac-arm64 */
  base: string;
  outDir: string;
}

export interface BuildDeltaResult {
  manifestPath: string;
  packPath: string;
  businessFiles: number;
  runtimeFiles: number;
  chunks: number;
  businessBytes: number;
  manifestBytes: number;
  packBytes: number;
}

function electronRuntimePath(platform: 'darwin' | 'win32', path: string) {
  if (platform === 'darwin') {
    if (path.startsWith('Contents/Frameworks/')) return true;
    if (path.startsWith('Contents/Resources/python/')) return true;
    if (path.startsWith('Contents/Resources/node/')) return true;
    if (/^Contents\/Resources\/[^/]+\.lproj\//.test(path)) return true;
    return path === 'Contents/Resources/electron.icns';
  }
  if (path === 'resources/update-helper.cjs') return true;
  if (path.startsWith('resources/python/') || path.startsWith('resources/node/')) return true;
  if (path.startsWith('locales/')) return true;
  if (path === 'LICENSES.chromium.html') return true;
  if (path.includes('/')) return false;
  const lower = path.toLowerCase();
  return (
    lower.endsWith('.dll') ||
    lower.endsWith('.pak') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.dat')
  );
}

/** Classify one installed path between the rare-changing runtime and the business block. */
export function classifyDeltaPath(
  platform: 'darwin' | 'win32',
  path: string,
  productName: string
): 'runtime' | 'business' | 'ignore' {
  // macOS re-signs the outer launcher after patching; the Electron Framework hashes
  // already identify the runtime, so the re-signed launcher is not compared.
  if (platform === 'darwin' && path === `Contents/MacOS/${productName}`) return 'ignore';
  return electronRuntimePath(platform, path) ? 'runtime' : 'business';
}

function toPosix(value: string) {
  return sep === '/' ? value : value.split(sep).join('/');
}

function walk(root: string, current: string, files: string[], links: string[]) {
  for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    if (entry.name === '.DS_Store' || entry.name === '_CodeSignature') continue;
    const full = join(current, entry.name);
    const rel = toPosix(relative(root, full));
    if (entry.isSymbolicLink()) links.push(rel);
    else if (entry.isDirectory()) walk(root, full, files, links);
    else if (entry.isFile()) files.push(rel);
  }
}

export function buildDeltaArtifacts(options: BuildDeltaOptions): BuildDeltaResult {
  const { root, platform, arch, version, productName, base, outDir } = options;
  if (!existsSync(root)) throw new Error(`Missing packaged app directory: ${root}`);
  const paths: string[] = [];
  const links: string[] = [];
  walk(root, root, paths, links);

  const chunks: DeltaChunk[] = [];
  const chunkIndex = new Map<string, number>();
  const packed = new Map<number, Buffer>();
  const business: DeltaBusinessFile[] = [];
  const runtimeFiles: DeltaRuntimeFile[] = [];
  const runtimeLinks: DeltaRuntimeLink[] = [];
  let businessBytes = 0;

  for (const rel of links) {
    runtimeLinks.push({ path: rel, target: readlinkSync(join(root, rel)) });
  }

  const registerChunk = (raw: Buffer) => {
    const digest = sha256Hex(raw);
    const existing = chunkIndex.get(digest);
    if (existing !== undefined) return existing;
    const id = chunks.length;
    const compressed = gzipSync(raw, { level: 6 });
    chunks.push({ sha256: digest, size: raw.length, offset: 0, length: compressed.length });
    chunkIndex.set(digest, id);
    packed.set(id, compressed);
    return id;
  };

  for (const rel of paths) {
    const kind = classifyDeltaPath(platform, rel, productName);
    if (kind === 'ignore') continue;
    const full = join(root, rel);
    const data = readFileSync(full);
    if (kind === 'runtime') {
      runtimeFiles.push({
        path: rel,
        size: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
      });
      continue;
    }
    const ids: number[] = [];
    for (const range of splitChunkRanges(data)) {
      ids.push(registerChunk(data.subarray(range.offset, range.offset + range.length)));
    }
    const executable = platform === 'darwin' && (statSync(full).mode & 0o111) !== 0;
    business.push({
      path: rel,
      size: data.length,
      sha256: sha256Hex(data),
      executable,
      chunks: ids,
    });
    businessBytes += data.length;
  }

  // Chunks are written in file order, so a changed file's missing chunks tend to be adjacent.
  const packChunk = `${base}.delta.pack`;
  mkdirSync(outDir, { recursive: true });
  const packPath = join(outDir, packChunk);
  const fd = openSync(packPath, 'w', 0o644);
  let offset = 0;
  try {
    for (let id = 0; id < chunks.length; id++) {
      const data = packed.get(id)!;
      chunks[id].offset = offset;
      offset += data.length;
      writeSync(fd, data);
    }
  } finally {
    closeSync(fd);
  }

  const manifest: DeltaManifest = {
    format: DELTA_FORMAT,
    version,
    platform,
    arch,
    runtime: { files: runtimeFiles, links: runtimeLinks },
    business,
    chunks,
  };
  parseDeltaManifest(manifest);
  const manifestJson = gzipSync(Buffer.from(JSON.stringify(manifest)), { level: 9 });
  const manifestPath = join(outDir, `${base}.delta.json.gz`);
  writeFileSync(manifestPath, manifestJson, { mode: 0o644 });

  return {
    manifestPath,
    packPath,
    businessFiles: business.length,
    runtimeFiles: runtimeFiles.length + runtimeLinks.length,
    chunks: chunks.length,
    businessBytes,
    manifestBytes: manifestJson.length,
    packBytes: offset,
  };
}
