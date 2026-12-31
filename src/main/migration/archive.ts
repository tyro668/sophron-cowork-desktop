import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rename, rm, statfs, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import sodium from 'libsodium-wrappers';
import { z } from 'zod';
import { verify, MigrationFailure } from './errors';

const MAGIC = Buffer.from('JIUSI-MIGRATION\x01');
const CHUNK = 1024 * 1024;
const MAX_MANIFEST = 64 * 1024;
const manifestSchema = z.strictObject({
  packageId: z.uuid(),
  version: z.string().max(128),
  created: z.number().int().positive(),
  platform: z.string().max(32),
  schema: z.number().int(),
  metadata: z.number().int(),
  bytes: z
    .number()
    .int()
    .positive()
    .max(256 * 1024 ** 3),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  key: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  tables: z.record(z.string(), z.number().int().nonnegative()),
});

export type Manifest = z.infer<typeof manifestSchema>;

export async function checkSpace(directory: string, bytes: number) {
  const fs = await statfs(directory);
  verify(fs.bavail * fs.bsize >= bytes, 'space');
}

export async function digestFile(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function readExact(file: FileHandle, length: number) {
  const buffer = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(buffer, offset, length - offset);
    verify(bytesRead > 0);
    offset += bytesRead;
  }
  return buffer;
}

async function writeAll(file: FileHandle, data: Uint8Array) {
  let offset = 0;
  while (offset < data.length) {
    const { bytesWritten } = await file.write(data.subarray(offset));
    verify(bytesWritten > 0, 'failed');
    offset += bytesWritten;
  }
}

// One authenticated manifest followed by fixed-size records. Even the last record
// has a known size. No archive paths or sender-controlled allocations are needed.
async function encrypt(input: FileHandle, output: FileHandle, manifest: Manifest, key: Buffer) {
  const { state, header } = sodium.crypto_secretstream_xchacha20poly1305_init_push(key);
  try {
    const message = sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
    const final = sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL;
    const push = (data: Buffer, tag: number) =>
      sodium.crypto_secretstream_xchacha20poly1305_push(state, data, MAGIC, tag);
    const metadata = push(Buffer.from(JSON.stringify(manifestSchema.parse(manifest))), message);
    verify(metadata.length <= MAX_MANIFEST);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(metadata.length);
    await writeAll(output, Buffer.concat([MAGIC, header, size, metadata]));
    for (let left = manifest.bytes; left > 0; left -= CHUNK) {
      const bytes = await readExact(input, Math.min(left, CHUNK));
      await writeAll(output, push(bytes, left <= CHUNK ? final : message));
    }
    await output.sync();
  } finally {
    sodium.free(state);
  }
}

export async function writeArchive(snapshot: string, destination: string, manifest: Manifest) {
  await sodium.ready;
  await checkSpace(
    dirname(destination),
    manifest.bytes + MAX_MANIFEST + Math.ceil(manifest.bytes / CHUNK) * 32
  );
  const key = randomBytes(32);
  const temporary = destination + '.' + randomUUID() + '.part';
  const input = await open(snapshot, 'r');
  try {
    const output = await open(temporary, 'wx', 0o600);
    try {
      await encrypt(input, output, manifest, key);
    } finally {
      await output.close();
    }
    await rename(temporary, destination);
    return key.toString('base64url');
  } finally {
    key.fill(0);
    await input.close();
    await rm(temporary, { force: true });
  }
}

function parseManifest(bytes: Uint8Array) {
  try {
    return manifestSchema.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));
  } catch {
    throw new MigrationFailure('invalid');
  }
}

export async function readArchive(path: string, code: string, snapshot: string): Promise<Manifest> {
  await sodium.ready;
  const key = Buffer.from(code, 'base64url');
  verify(key.length === 32 && code === key.toString('base64url'));
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    verify(stat.isFile());
    verify((await readExact(file, MAGIC.length)).equals(MAGIC), 'incompatible');
    const header = await readExact(file, sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES);
    const state = sodium.crypto_secretstream_xchacha20poly1305_init_pull(header, key);
    try {
      const overhead = sodium.crypto_secretstream_xchacha20poly1305_ABYTES;
      const pull = async (length: number, last = false) => {
        const cipher = await readExact(file, length);
        const record = sodium.crypto_secretstream_xchacha20poly1305_pull(state, cipher, MAGIC);
        const tag = last
          ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
          : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
        verify(record && record.tag === tag);
        return record.message;
      };
      const size = (await readExact(file, 4)).readUInt32BE();
      verify(size > overhead && size <= MAX_MANIFEST);
      const manifest = parseManifest(await pull(size));
      const { bytes } = manifest;
      verify(
        stat.size ===
          MAGIC.length + header.length + 4 + size + bytes + Math.ceil(bytes / CHUNK) * overhead
      );
      await checkSpace(dirname(snapshot), bytes * 2);
      const hash = createHash('sha256');
      const output = await open(snapshot, 'wx', 0o600);
      try {
        for (let left = bytes; left > 0; left -= CHUNK) {
          const data = await pull(Math.min(CHUNK, left) + overhead, left <= CHUNK);
          hash.update(data);
          await writeAll(output, data);
        }
        verify(hash.digest('hex') === manifest.sha256 && (await file.stat()).size === stat.size);
        await output.sync();
      } finally {
        await output.close();
      }
      return manifest;
    } finally {
      sodium.free(state);
    }
  } finally {
    key.fill(0);
    await file.close();
  }
}
