import { open, unlink } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import type { SaveCloudResourceInput, SaveCloudResourceResult } from '../../shared/contracts';

export function cloudSaveOptions(input: SaveCloudResourceInput) {
  const name = input.kind === 'table' ? `${input.tableName}.csv` : input.fileName;
  const extension = extname(name).slice(1).toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(extension)) throw new Error('Unsupported cloud file format');
  const stem = name
    .slice(0, -extension.length - 1)
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_')
    .replace(/^[. ]+/, '')
    .slice(0, 100);
  return {
    defaultPath: `${stem || 'download'}.${extension}`,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  };
}

// Only the native save dialog supplies a path. Reserve a new file before starting an export;
// never overwrite an existing local file or keep a partial download after a failed transfer.
export async function saveNewCloudDownload(
  path: string,
  extension: string,
  download: () => Promise<Response>
): Promise<SaveCloudResourceResult> {
  const filePath = path.toLowerCase().endsWith(`.${extension}`) ? path : `${path}.${extension}`;
  const file = await open(filePath, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    throw new Error(error.code === 'EEXIST' ? 'CLOUD_SAVE_EXISTS' : 'CLOUD_SAVE_FAILED');
  });
  try {
    const response = await download();
    if (!response.ok || !response.body) throw new Error('Cloud download failed');
    await file.writeFile(response.body);
    const { size } = await file.stat();
    await file.close();
    return { canceled: false, name: basename(filePath), bytes: size };
  } catch (error) {
    await file.close().catch(() => undefined);
    await unlink(filePath).catch(() => undefined);
    throw error;
  }
}
