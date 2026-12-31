import { coreContext } from '../../core/context';
import { app, dialog, type IpcMainInvokeEvent } from 'electron';
import { isDeepStrictEqual } from 'node:util';
import { matchSources, applySourceMapping } from '../../migration/source-mapping';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { extname } from 'node:path';
import type {
  MigrationPreview,
  MigrationResult,
  MigrationService,
} from '../../../shared/contracts/migration';
import { hasActiveAiRuns } from '../../agent/ai-runs';
import { appContext } from '../../app/context';
import { getDatabase } from '../../db/database';
import { handleIpc } from '../../ipc-handle';
import { getLibraries, isMigrationPaused } from '../../migration/libraries';
import {
  checkIdle,
  exportLibrary,
  libraryCounts,
  prepareLibrary,
  previewLibrary,
  type StagedLibrary,
} from '../../migration/snapshot';
import { MigrationFailure, verify } from '../../migration/errors';
import { harnessMessage } from '../../utils/harness-messages';

const extension = 'jiusi-migration';
const previewLifetime = 10 * 60 * 1000;
interface PendingImport extends StagedLibrary {
  sender: number;
  ticket: string;
  timeout: NodeJS.Timeout;
  dispose: () => void;
}

let pending: PendingImport | undefined;
let working = false;
let restarting = false;

function takePreview(sender: number, ticket: string) {
  verify(pending && pending.sender === sender && pending.ticket === ticket, 'expired');
  const item = pending;
  pending = undefined;
  clearTimeout(item.timeout);
  item.dispose();
  return item;
}

async function cleanup(item: StagedLibrary) {
  await rm(item.directory, { recursive: true, force: true });
}

async function cancelPreview() {
  if (pending) await cleanup(takePreview(pending.sender, pending.ticket));
}

function requireWindow(event: IpcMainInvokeEvent) {
  const win = appContext.mainWindow;
  verify(
    win &&
      !win.isDestroyed() &&
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame,
    'failed'
  );
  return win;
}

async function action<T>(
  event: IpcMainInvokeEvent,
  work: () => Promise<T> | T
): Promise<MigrationResult<T>> {
  if (working || restarting) return { ok: false, error: 'busy' };
  working = true;
  try {
    requireWindow(event);
    return { ok: true, value: await work() };
  } catch (error) {
    // Do not send DB exceptions, file paths or key material through IPC.
    if (error instanceof MigrationFailure) return { ok: false, error: error.reason };
    if ((error as NodeJS.ErrnoException)?.code === 'ENOSPC') return { ok: false, error: 'space' };
    return { ok: false, error: 'failed' };
  } finally {
    working = false;
  }
}

async function withIdleLibrary<T>(work: () => Promise<T>) {
  const store = coreContext.dataPipelineStore;
  verify(store, 'busy');
  const scheduler = coreContext.automationScheduler;
  scheduler?.stop();
  try {
    return await store.withMigrationLock(async () => {
      verify(!hasActiveAiRuns() && !coreContext.sessionManager?.hasPendingPrompts(), 'busy');
      checkIdle(getDatabase().raw);
      return work();
    });
  } finally {
    if (!restarting && !isMigrationPaused('automation') && !appContext.isQuitting)
      scheduler?.start();
  }
}

function restart() {
  restarting = true;
  app.relaunch();
  setImmediate(() => app.quit());
}

function filters() {
  return [{ name: harnessMessage('migrationFile'), extensions: [extension] }];
}

async function savePackage(event: IpcMainInvokeEvent) {
  const result = await dialog.showSaveDialog(requireWindow(event), {
    defaultPath: 'Jiusi-' + new Date().toISOString().slice(0, 10) + '.' + extension,
    filters: filters(),
  });
  if (result.canceled || !result.filePath) throw new MigrationFailure('cancelled');
  const destination = result.filePath;
  verify(extname(destination).toLowerCase() === '.' + extension);
  requireWindow(event);
  const libraries = getLibraries();
  return withIdleLibrary(() =>
    exportLibrary(getDatabase().raw, libraries.root, libraries.path, destination, app.getVersion())
  );
}

async function preview(event: IpcMainInvokeEvent, code: string): Promise<MigrationPreview> {
  await cancelPreview();
  const result = await dialog.showOpenDialog(requireWindow(event), {
    properties: ['openFile'],
    filters: filters(),
  });
  if (result.canceled || !result.filePaths.length) throw new MigrationFailure('cancelled');
  const libraries = getLibraries();
  const staged = await previewLibrary(getDatabase().raw, libraries.root, result.filePaths[0], code);
  try {
    requireWindow(event);
    const ticket = randomUUID();
    const { manifest, counts } = staged;
    const cancel = () => {
      if (pending?.ticket === ticket) void cancelPreview().catch(() => undefined);
    };
    event.sender.once('destroyed', cancel);
    pending = {
      ...staged,
      sender: event.sender.id,
      ticket,
      timeout: setTimeout(cancel, previewLifetime).unref(),
      dispose: () => event.sender.removeListener('destroyed', cancel),
    };
    return {
      ticket,
      counts,
      unresolved: staged.unresolved.size,
      created: manifest.created,
      bytes: manifest.bytes,
      platform: manifest.platform,
      version: manifest.version,
      existingId: libraries.findPackage(manifest.packageId),
    };
  } catch (error) {
    await cleanup(staged);
    throw error;
  }
}

async function restore(event: IpcMainInvokeEvent, ticket: string, name: string) {
  const item = takePreview(event.sender.id, ticket);
  try {
    await withIdleLibrary(async () => {
      const libraries = getLibraries();
      await prepareLibrary(getDatabase().raw, item);
      requireWindow(event);
      checkIdle(getDatabase().raw);
      libraries.install(item.directory, item.manifest.packageId, name);
      restart();
    });
  } finally {
    await cleanup(item);
  }
}

function activate(service: MigrationService) {
  verify(isMigrationPaused(service));
  const libraries = getLibraries();
  if (service === 'automation') libraries.select(libraries.current);
  libraries.activate(service);
  restart();
}

export function registerMigrationIpc() {
  let mapping:
    | {
        ticket: string;
        directory: string;
        plan: Awaited<ReturnType<typeof matchSources>>;
        sender: number;
        expires: number;
      }
    | undefined;

  handleIpc('migration.matchSources', (event) =>
    action(event, async () => {
      verify(isMigrationPaused('automation'));
      const result = await dialog.showOpenDialog(requireWindow(event), {
        properties: ['openDirectory'],
      });
      const directory = result.filePaths[0];
      if (result.canceled || !directory) throw new MigrationFailure('cancelled');
      const ticket = randomUUID();
      const plan = await matchSources(getDatabase().raw, directory);
      mapping = {
        ticket,
        directory,
        plan,
        sender: event.sender.id,
        expires: Date.now() + previewLifetime,
      };
      return { ticket, directory, matches: plan.matches };
    })
  );
  handleIpc('migration.remapSources', (event, ticket: string) =>
    action(event, () =>
      withIdleLibrary(async () => {
        verify(
          mapping &&
            mapping.sender === event.sender.id &&
            ticket === mapping.ticket &&
            mapping.expires > Date.now() &&
            isMigrationPaused('automation'),
          'expired'
        );
        const { plan, directory } = mapping;
        mapping = undefined;
        const db = getDatabase().raw;
        verify(isDeepStrictEqual(plan, await matchSources(db, directory)), 'expired');
        applySourceMapping(db, plan);
      })
    )
  );
  app.on('before-quit', () => {
    void cancelPreview().catch(() => undefined);
  });
  handleIpc('migration.overview', (event) =>
    action(event, () => ({
      current: getLibraries().current,
      libraries: getLibraries().list(),
      counts: libraryCounts(getDatabase().raw),
    }))
  );
  handleIpc('migration.export', (event) => action(event, () => savePackage(event)));
  handleIpc('migration.preview', (event, code: string) =>
    action(event, () => preview(event, code))
  );
  handleIpc('migration.cancel', (event, ticket: string) =>
    action(event, () => cleanup(takePreview(event.sender.id, ticket)))
  );
  handleIpc('migration.restore', (event, ticket: string, name: string) =>
    action(event, () => restore(event, ticket, name))
  );
  handleIpc('migration.switch', (event, id: string) =>
    action(event, () =>
      withIdleLibrary(async () => {
        await cancelPreview();
        getLibraries().select(id);
        restart();
      })
    )
  );
  handleIpc('migration.activate', (event, service: MigrationService) =>
    action(event, () => withIdleLibrary(async () => activate(service)))
  );
}
