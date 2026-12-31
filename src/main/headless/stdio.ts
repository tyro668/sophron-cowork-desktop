import { Console } from 'node:console';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { request } from '../../shared/contracts/sophorn';
import { openCore } from './index';

// The CLI uses a dedicated IPC reply pipe, isolated even from native stdout writes.
// A standalone engine accepts trusted local clients over stdin/stdout only.
globalThis.console = new Console(process.stderr);
const ipc = Boolean(process.send);
function send(response: object) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...response }, (_, value) =>
    typeof value === 'bigint' ? value.toString() : value
  );
  if (ipc) {
    if (process.connected)
      process.send?.(json, (error: Error | null) => {
        if (error) interrupt();
      });
  } else if (!process.stdout.destroyed) process.stdout.write(json + '\n');
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let core: Awaited<ReturnType<typeof openCore>> | undefined;
let interrupted = false;
let deadline: NodeJS.Timeout | undefined;
function guardShutdown() {
  // Only the standalone process may force exit. OS locks release even on abnormal exit.
  deadline ??= setTimeout(() => process.exit(1), 35000).unref();
}
function interrupt() {
  if (interrupted) return;
  interrupted = true;
  guardShutdown();
  lines.close();
  process.stdin.pause();
  void core?.close().catch(() => {
    process.exitCode = 1;
  });
}
for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(signal, interrupt);
if (ipc) {
  process.on('disconnect', interrupt);
  process.on('message', (message) => {
    if (message === 'cancel') interrupt();
  });
}
process.stdout.on('error', interrupt);
process.on('unhandledRejection', (reason) => {
  // Never log a rejection payload: it may contain a provider response or credentials.
  console.error('[Core] Unhandled rejection', reason instanceof TypeError ? '(type)' : '(runtime)');
  process.exitCode = 1;
  interrupt();
});

async function handle(line: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const parsed = request.safeParse(raw);
  if (!parsed.success) {
    const id =
      raw && typeof raw === 'object' && 'id' in raw && ['number', 'string'].includes(typeof raw.id)
        ? raw.id
        : null;
    return send({ id, error: { code: -32600, message: 'Invalid request or parameters' } });
  }
  const call = parsed.data;
  try {
    core ??= await openCore(send);
    if (interrupted) return;
    const result = await core.execute(call);
    send({ id: call.id, result });
  } catch (error) {
    send({
      id: call.id,
      error: { code: -32000, message: error instanceof Error ? error.message : 'Command failed' },
    });
  }
}
try {
  for await (const line of lines) {
    if (interrupted) break;
    await handle(line);
    if (!ipc && process.stdout.writableNeedDrain && !process.stdout.destroyed)
      await once(process.stdout, 'drain');
  }
} finally {
  guardShutdown();
  try {
    await core?.close();
  } finally {
    if (process.connected) process.disconnect?.();
  }
}
