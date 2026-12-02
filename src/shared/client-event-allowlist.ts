import type { ClientEvent } from '../shared/contracts';

export const ALLOWED_CLIENT_EVENT_TYPES = [
  'session.start',
  'session.continue',
  'session.queue.get',
  'session.queue.setMode',
  'session.queue.update',
  'session.queue.reorder',
  'session.queue.remove',
  'session.stop',
  'session.delete',
  'session.rename',
  'session.duplicate',
  'session.batchDelete',
  'session.list',
  'session.search',
  'session.getMessages',
  'session.getTraceSteps',
  'project.create',
  'project.rename',
  'project.renameByCwd',
  'project.delete',
  'permission.response',
  'sudo.password.response',
  'settings.update',
  'folder.select',
  'folders.select',
  'workdir.get',
  'workdir.set',
  'workdir.select',
] as const satisfies readonly ClientEvent['type'][];

const ALLOWED_CLIENT_EVENT_SET: ReadonlySet<string> = new Set(ALLOWED_CLIENT_EVENT_TYPES);

export function isAllowedClientEventType(type: string): type is ClientEvent['type'] {
  return ALLOWED_CLIENT_EVENT_SET.has(type);
}
