import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { LibraryProfile, MigrationService } from '../../shared/contracts/migration';
import { CORE_PROFILE_MARKER } from '../core/profile-marker';
import { verify } from './errors';

const local = 'local';
const services = ['automation', 'connections', 'gateway'] as const;
const libraryId = z.union([z.literal(local), z.uuid()]);
const selectionSchema = z.object({ id: libraryId, previous: libraryId.optional() });
const librarySchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(64),
  packageId: z.uuid(),
  paused: z.array(z.enum(services)),
});
type ImportedLibrary = z.infer<typeof librarySchema>;

// A local pointer is needed before Electron, the credential store or SQLite opens a profile.
// Only directories published by rename are discoverable. Never derive paths from a package.
function publishJson(path: string, value: unknown) {
  const temporary = path + '.' + randomUUID();
  try {
    writeFileSync(temporary, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export class LibraryRegistry {
  readonly root: string;
  readonly current: string;
  readonly previous?: string;
  private readonly imported: ImportedLibrary[] = [];

  constructor(readonly base: string) {
    if (existsSync(join(base, CORE_PROFILE_MARKER))) {
      throw new Error('Desktop cannot open a Sophorn Core profile');
    }
    this.root = join(base, 'libraries');
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    for (const entry of readdirSync(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = join(this.root, entry.name);
      if (entry.name.startsWith('.transfer-') && z.uuid().safeParse(entry.name.slice(10)).success) {
        rmSync(path, { recursive: true, force: true });
        continue;
      }
      if (!z.uuid().safeParse(entry.name).success || existsSync(join(path, CORE_PROFILE_MARKER)))
        continue;
      try {
        const item = librarySchema.parse(
          JSON.parse(readFileSync(join(path, 'library.json'), 'utf8'))
        );
        if (entry.name === item.id && statSync(join(path, 'data', 'cowork.db')).isFile())
          this.imported.push(item);
      } catch {
        // An incomplete profile must never be initialized as an empty library.
      }
    }
    const pointer = join(this.root, 'current');
    let selected: z.infer<typeof selectionSchema> | undefined;
    try {
      if (existsSync(pointer))
        selected = selectionSchema.parse(JSON.parse(readFileSync(pointer, 'utf8')));
    } catch {
      // A damaged pointer must never be treated as a path.
    }
    this.current = this.imported.find((item) => item.id === selected?.id)?.id ?? local;
    this.previous = selected?.id === this.current ? selected.previous : undefined;
  }

  get path() {
    return this.current === local ? this.base : join(this.root, this.current);
  }

  list(): LibraryProfile[] {
    return [
      { id: local, name: '', paused: [] },
      ...this.imported.map(({ id, name, paused }) => ({ id, name, paused })),
    ];
  }

  findPackage(id: string) {
    return this.imported.find((item) => item.packageId === id)?.id;
  }

  isPaused(service: MigrationService) {
    return (
      this.imported.find((item) => item.id === this.current)?.paused.includes(service) ?? false
    );
  }

  activate(service: MigrationService) {
    const item = this.imported.find((item) => item.id === this.current);
    verify(item && item.paused.includes(service));
    publishJson(join(this.path, 'library.json'), {
      ...item,
      paused: item.paused.filter((key) => key !== service),
    });
  }

  install(staging: string, packageId: string, name: string) {
    verify(
      !this.findPackage(packageId) && !this.imported.some((item) => item.name === name.trim())
    );
    const item = librarySchema.parse({ id: randomUUID(), packageId, name, paused: [...services] });
    publishJson(join(staging, 'library.json'), item);
    renameSync(staging, join(this.root, item.id));
    this.imported.push(item);
    this.select(item.id);
  }

  select(id: string) {
    verify(this.list().some((item) => item.id === id));
    const path = id === local ? this.base : join(this.root, id);
    verify(statSync(join(path, 'data', 'cowork.db')).isFile());
    publishJson(join(this.root, 'current'), { id, previous: this.current });
  }

  finishStartup(success: boolean) {
    if (!this.previous) return;
    publishJson(join(this.root, 'current'), { id: success ? this.current : this.previous });
  }
}

let registry: LibraryRegistry | undefined;

export function initializeLibraries(base: string) {
  registry = new LibraryRegistry(base);
  return registry;
}

export function getLibraries() {
  if (!registry) throw new Error('Library registry not initialized');
  return registry;
}

export function isSwitchingLibraries() {
  return !!registry?.previous;
}

export function finishLibraryStartup(success: boolean) {
  registry?.finishStartup(success);
}

export function isMigrationPaused(service: MigrationService) {
  return registry?.isPaused(service) ?? false;
}

export function importedLibraryId() {
  return isImportedLibrary() ? registry?.current : undefined;
}

export function isImportedLibrary() {
  return !!registry && registry.current !== local;
}
