import { harnessDatabase } from './fixtures/harness-db';
import { describe, expect, it, vi, beforeEach, type Mock } from 'vitest';
import type { DatabaseInstance } from '../src/main/db/database';
import type { ServerEvent } from '../src/shared/contracts';
import type { PendingSteerEntry } from '../src/main/agent/agent-runner';

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => '/tmp',
    getVersion: () => '0.0.0',
  },
}));

vi.mock('electron-store', () => {
  class MockStore<T extends Record<string, unknown>> {
    public store: Record<string, unknown>;
    public path = '/tmp/mock-queue-controls-config.json';

    constructor(options: { defaults?: Record<string, unknown> }) {
      this.store = { ...(options?.defaults || {}) };
    }

    get<K extends keyof T>(key: K): T[K] {
      return this.store[key as string] as T[K];
    }

    set(key: string | Record<string, unknown>, value?: unknown): void {
      if (typeof key === 'string') {
        this.store[key] = value;
        return;
      }
      this.store = { ...this.store, ...key };
    }
  }

  return { default: MockStore };
});

vi.mock('../src/main/agent/agent-runner', () => ({
  AgentRunner: class {
    run = vi.fn().mockResolvedValue({ status: 'succeeded' });
    cancel = vi.fn();
    syncSteeringQueue = vi.fn().mockReturnValue(true);
    clearSteeringQueue = vi.fn();
    handleQuestionResponse = vi.fn();
  },
}));

vi.mock('../src/main/mcp/mcp-config-store', () => ({
  mcpConfigStore: {
    getEnabledServers: () => [],
  },
}));

import { SessionManager } from '../src/main/session/session-manager';

function createMockDb() {
  const storage = harnessDatabase();
  storage.raw
    .prepare(
      "INSERT INTO sessions(id,title,cwd,created_at,updated_at) VALUES ('s1','Test','/tmp',0,0)"
    )
    .run();
  return storage as unknown as DatabaseInstance;
}

describe('SessionManager queued turn controls (steer, reorder, edit, remove)', () => {
  let db: DatabaseInstance;
  let sendToRenderer: Mock<(event: ServerEvent) => void>;

  beforeEach(() => {
    db = createMockDb();
    sendToRenderer = vi.fn<(event: ServerEvent) => void>();
  });

  it('supports editing, reordering, and removing queued turns while a turn is running', async () => {
    const manager = new SessionManager(db, sendToRenderer);
    const runtime = manager as unknown as {
      ensureSandboxInitialized: Mock;
      runSessionTitleGeneration: Mock;
      agentRunner: { run: Mock; syncSteeringQueue: Mock; clearSteeringQueue: Mock };
    };
    vi.spyOn(runtime, 'ensureSandboxInitialized').mockResolvedValue(undefined);
    vi.spyOn(runtime, 'runSessionTitleGeneration').mockResolvedValue(undefined);

    let finishFirst!: () => void;
    runtime.agentRunner.run
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = () => resolve({ status: 'succeeded' });
          })
      )
      .mockResolvedValue({ status: 'succeeded' });

    await manager.continueSession('s1', 'first');
    await vi.waitFor(() => expect(runtime.agentRunner.run).toHaveBeenCalledTimes(1));

    const second = await manager.continueSession('s1', 'second', undefined, { messageId: 'm2' });
    const third = await manager.continueSession('s1', 'third', undefined, { messageId: 'm3' });
    const fourth = await manager.continueSession('s1', 'fourth', undefined, { messageId: 'm4' });

    expect(manager.getQueuedTurns('s1').map((item) => item.prompt)).toEqual([
      'second',
      'third',
      'fourth',
    ]);

    // Edit queued turn prompt
    const edited = await manager.updateQueuedTurn('s1', third.turnId, 'third-edited');
    expect(edited.ok).toBe(true);
    expect(edited.items.map((item) => item.prompt)).toEqual(['second', 'third-edited', 'fourth']);

    // Reorder: move third-edited up to position 0
    const reordered = manager.reorderQueuedTurn('s1', third.turnId, 'up');
    expect(reordered.ok).toBe(true);
    expect(reordered.items.map((item) => item.prompt)).toEqual([
      'third-edited',
      'second',
      'fourth',
    ]);

    // Remove fourth without stopping the active run
    const removed = manager.removeQueuedTurn('s1', fourth.turnId);
    expect(removed.ok).toBe(true);
    expect(removed.items.map((item) => item.prompt)).toEqual(['third-edited', 'second']);
    await expect(fourth.completion).resolves.toEqual({ status: 'cancelled' });

    // Finish active turn -> remaining queued turns execute in the updated order with edited prompt
    finishFirst();
    await manager.waitForSessionIdle('s1');

    expect(runtime.agentRunner.run.mock.calls.map((call) => call[1])).toEqual([
      'first',
      'third-edited',
      'second',
    ]);
    expect(second.turnId).toBeTruthy();
  });

  it('supports toggling between steer and queue modes and promotes steered turns when consumed', async () => {
    const manager = new SessionManager(db, sendToRenderer);
    const runtime = manager as unknown as {
      ensureSandboxInitialized: Mock;
      runSessionTitleGeneration: Mock;
      agentRunner: { run: Mock; syncSteeringQueue: Mock; clearSteeringQueue: Mock };
    };
    vi.spyOn(runtime, 'ensureSandboxInitialized').mockResolvedValue(undefined);
    vi.spyOn(runtime, 'runSessionTitleGeneration').mockResolvedValue(undefined);

    let finishFirst!: () => void;
    runtime.agentRunner.run
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = () => resolve({ status: 'succeeded' });
          })
      )
      .mockResolvedValue({ status: 'succeeded' });

    await manager.continueSession('s1', 'initial');
    await vi.waitFor(() => expect(runtime.agentRunner.run).toHaveBeenCalledTimes(1));

    const followUp = await manager.continueSession('s1', 'focus on SQL performance', undefined, {
      messageId: 'm-steer',
    });

    // Switch to steer mode
    const steered = await manager.setQueuedTurnMode('s1', followUp.turnId, 'steer');
    expect(steered.ok).toBe(true);
    expect(steered.items[0].mode).toBe('steer');
    expect(runtime.agentRunner.syncSteeringQueue).toHaveBeenCalledTimes(1);
    const syncedEntries = runtime.agentRunner.syncSteeringQueue.mock
      .calls[0][1] as PendingSteerEntry[];
    expect(syncedEntries).toHaveLength(1);
    expect(syncedEntries[0].text).toBe('focus on SQL performance');

    // Switch back to queue mode before consumption
    const backToQueue = await manager.setQueuedTurnMode('s1', followUp.turnId, 'queue');
    expect(backToQueue.items[0].mode).toBe('queue');
    expect(runtime.agentRunner.syncSteeringQueue).toHaveBeenLastCalledWith('s1', []);

    // Switch to steer again and simulate SDK consuming the steering message mid-run
    await manager.setQueuedTurnMode('s1', followUp.turnId, 'steer');
    const latestEntries = runtime.agentRunner.syncSteeringQueue.mock.calls.at(
      -1
    )?.[1] as PendingSteerEntry[];
    latestEntries[0].onConsumed();

    // Consumed steering turn is removed from pending queue and settled
    expect(manager.getQueuedTurns('s1')).toEqual([]);
    await expect(followUp.completion).resolves.toEqual({ status: 'succeeded' });
    expect(
      sendToRenderer.mock.calls.some(
        ([event]) =>
          event.type === 'stream.message' &&
          event.payload.message.id === 'm-steer' &&
          event.payload.message.role === 'user'
      )
    ).toBe(true);

    // Finishing the first turn should NOT run the already-steered turn a second time
    finishFirst();
    await manager.waitForSessionIdle('s1');
    expect(runtime.agentRunner.run).toHaveBeenCalledTimes(1);
  });
});
