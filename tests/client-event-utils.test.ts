import { describe, expect, it } from 'vitest';
import { eventRequiresSessionManager } from '../src/main/client-event-utils';
import type { ClientEvent } from '../src/renderer/types';

function makeEvent(type: ClientEvent['type']): ClientEvent {
  switch (type) {
    case 'session.start':
      return { type, payload: { title: 'Hello', prompt: 'World' } };
    case 'session.continue':
      return { type, payload: { sessionId: 'session-1', prompt: 'Next' } };
    case 'session.queue.get':
      return { type, payload: { sessionId: 'session-1' } };
    case 'session.queue.setMode':
      return { type, payload: { sessionId: 'session-1', turnId: 'turn-1', mode: 'steer' } };
    case 'session.queue.update':
      return { type, payload: { sessionId: 'session-1', turnId: 'turn-1', prompt: 'Edited' } };
    case 'session.queue.reorder':
      return { type, payload: { sessionId: 'session-1', turnId: 'turn-1', direction: 'up' } };
    case 'session.queue.remove':
      return { type, payload: { sessionId: 'session-1', turnId: 'turn-1' } };
    case 'session.stop':
    case 'session.delete':
    case 'session.getMessages':
    case 'session.getTraceSteps':
      return { type, payload: { sessionId: 'session-1' } };
    case 'session.rename':
      return { type, payload: { sessionId: 'session-1', title: 'Renamed' } };
    case 'session.duplicate':
      return { type, payload: { sessionId: 'session-1' } };
    case 'session.batchDelete':
      return { type, payload: { sessionIds: ['session-1'] } };
    case 'project.create':
      return { type, payload: { folders: ['/tmp/project'], name: 'Project' } };
    case 'project.rename':
      return { type, payload: { projectId: 'project-1', name: 'Project' } };
    case 'project.renameByCwd':
      return { type, payload: { cwd: '/tmp/project', name: 'Project' } };
    case 'project.delete':
      return { type, payload: { projectId: 'project-1' } };
    case 'session.search':
      return { type, payload: { query: 'orders.xlsx' } };
    case 'session.list':
    case 'settings.update':
    case 'folder.select':
    case 'folders.select':
    case 'workdir.get':
      return { type, payload: {} };
    case 'permission.response':
      return { type, payload: { toolUseId: 'tool-1', result: 'allow' } };
    case 'sudo.password.response':
      return { type, payload: { toolUseId: 'tool-1', password: null } };
    case 'workdir.set':
      return { type, payload: { path: '/tmp/demo' } };
    case 'workdir.select':
      return { type, payload: { currentPath: '/tmp/demo' } };
    default: {
      const exhaustiveCheck: never = type;
      return exhaustiveCheck;
    }
  }
}

describe('eventRequiresSessionManager', () => {
  it('requires a session manager only for session and permission events', () => {
    const requiredTypes: ClientEvent['type'][] = [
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
      'permission.response',
      'sudo.password.response',
    ];

    for (const type of requiredTypes) {
      expect(eventRequiresSessionManager(makeEvent(type))).toBe(true);
    }
  });

  it('allows folder and workdir interactions before session manager is ready', () => {
    const optionalTypes: ClientEvent['type'][] = [
      'settings.update',
      'folder.select',
      'folders.select',
      'workdir.get',
      'workdir.set',
      'workdir.select',
      'project.create',
      'project.rename',
      'project.renameByCwd',
      'project.delete',
    ];

    for (const type of optionalTypes) {
      expect(eventRequiresSessionManager(makeEvent(type))).toBe(false);
    }
  });
});
