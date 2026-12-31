import { request } from '../../shared/contracts/sophorn';
import { subscribe } from '../core/outputs';
import { dispatch, runSummary } from './dispatch';
import { claimProfile } from './profile';
import { host } from './host';

export const version = host.version;
export type Notification = {
  method: 'automation.completed';
  params: ReturnType<typeof runSummary>;
};
let used = false;

/**
 * One lifetime per process. Do not expose service references that outlive the lock.
 * close() waits for ongoing work without a timeout; never reuse the profile until it resolves.
 */
export async function openCore(notify?: (event: Notification) => void) {
  if (used) throw new Error('Only one Core lifetime per process is supported');
  const release = claimProfile();
  used = true;
  let cleanup: (() => Promise<void>) | undefined;
  let unsubscribe: (() => void) | undefined;
  let closing: Promise<void> | undefined;
  const controller = new AbortController();
  let pending = Promise.resolve();

  async function dispose() {
    try {
      unsubscribe?.();
      await cleanup?.();
    } finally {
      release();
    }
  }

  try {
    const { stopCore } = await import('../core/stop');
    cleanup = stopCore;
    const { startCore } = await import('../core/start');
    await startCore({ paused: () => true, switchingLibraries: false });
    const { commands } = await import('../core/commands');

    async function execute(input: unknown) {
      if (closing) throw new Error('Core is closing');
      const call = request.parse(input);
      const result = pending.then(async () => {
        controller.signal.throwIfAborted();
        if (call.method !== 'events.subscribe' && call.method !== 'automation.watch')
          return dispatch(commands, call, controller.signal);
        if (!notify) throw new Error('A notification callback is required');
        unsubscribe ??= subscribe((event) => {
          if (event.type === 'automation.completed')
            notify({ method: event.type, params: runSummary(event.payload.run) });
        });
        if (call.method === 'automation.watch') commands.automations.startScheduler();
        return true;
      });
      pending = result.then(
        () => {},
        () => {}
      );
      return result;
    }
    function close() {
      if (closing) return closing;
      // Do not admit new timer ticks while an in-flight command is finishing.
      closing = pending.then(async () => {
        // A timeout must not unlock a live writer. Only the standalone process
        // has a hard exit deadline. Embedded callers await the actual drain.
        try {
          await commands.automations.drainScheduler();
        } finally {
          await dispose();
        }
      });
      controller.abort();
      commands.automations.stopScheduler();
      return closing;
    }
    return { execute, close };
  } catch (error) {
    await dispose();
    throw error;
  }
}
