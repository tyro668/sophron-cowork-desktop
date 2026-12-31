#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fork } from 'node:child_process';
import { join } from 'node:path';
import { request } from '../../shared/contracts/sophorn';

declare const __SOPHORN_VERSION__: string;
const usage = `Sophorn CLI ${__SOPHORN_VERSION__}
  project list | project create <folder> [name]
  session list | session search <text> [limit] | session create <project-id> <title>
  ai ask <prompt>
  data flow <file.jflow> [limit]
  data sources | data import <file> [name] | data preview <table-id> [limit] [offset]
  automation list | automation create-preview <table-id> <name> [limit]
  automation run <id> | automation runs <id>
  automation schedule-preview <table-id> <name> <seconds> | automation watch
  --help | --version

SOPHORN_HOME: empty or existing Core profile (default ~/.sophorn). Results are JSON.`;

function parseArgs([group, action, ...args]: string[]) {
  const [a, b, c] = args;
  const method = `${group}.${action?.replace(/-p/g, 'P')}`;
  const number = (s?: string) => (s === undefined ? undefined : /^\d+$/.test(s) ? Number(s) : NaN);
  const inputs: Record<string, object> = {
    'ai.ask': { prompt: a },
    'data.flow': {
      workflow: method === 'data.flow' && a ? readFileSync(a, 'utf8') : undefined,
      limit: number(b),
    },
    'automation.schedulePreview': { id: a, name: b, seconds: number(c) },
    'project.create': { folder: a, name: b },
    'session.search': { query: a, limit: number(b) },
    'session.create': { projectId: a, title: b },
    'data.import': { filePath: a, name: b },
    'data.preview': { id: a, limit: number(b), offset: number(c) },
    'automation.createPreview': { id: a, name: b, limit: number(c) },
    'automation.run': { id: a },
    'automation.runs': { id: a },
  };
  const params = inputs[method] ?? {};
  if (args.length > Object.keys(params).length || method === 'events.subscribe') return;
  const parsed = request.safeParse({ jsonrpc: '2.0', id: 1, method, params });
  return parsed.success ? parsed.data : undefined;
}

async function main(args: string[]) {
  if (!args.length || (args.length === 1 && ['-h', '--help'].includes(args[0])))
    return console.log(usage);
  if (args.length === 1 && args[0] === '--version') return console.log(__SOPHORN_VERSION__);
  const call = parseArgs(args);
  if (!call) {
    process.exitCode = 2;
    console.error(usage);
    return;
  }
  const watch = call.method === 'automation.watch';
  const engine = fork(join(import.meta.dirname, 'engine.mjs'), [], {
    execArgv: [],
    stdio: ['pipe', 'ignore', process.env.SOPHORN_DEBUG === '1' ? 'inherit' : 'ignore', 'ipc'],
  });
  let interrupted = false;
  function cancel() {
    if (interrupted) return;
    interrupted = true;
    console.error('Waiting for Sophorn Core to finish...');
    // Let the child close its IPC channel after draining. Calling disconnect()
    // here can suppress ChildProcess 'close' on Node 22 (unsettled top-level await).
    if (engine.connected) engine.send('cancel', () => {});
    engine.stdin?.end();
  }
  process.on('SIGINT', cancel);
  process.on('SIGTERM', cancel);
  process.on('SIGHUP', cancel);
  process.stdout.on('error', cancel);
  let response: string | undefined;
  const code = await new Promise<number | null>((done, reject) => {
    engine.once('error', reject);
    engine.once('close', done);
    engine.on('message', (raw) => {
      if (typeof raw !== 'string') return;
      if (!watch) {
        response = raw;
        return;
      }
      try {
        const reply = JSON.parse(raw);
        if (
          reply.jsonrpc !== '2.0' ||
          (reply.id !== call.id && reply.method !== 'automation.completed')
        )
          throw new Error('Invalid event');
        if (reply.id === call.id) response = raw;
        if (reply.error) engine.stdin?.end();
        else console.log(raw);
      } catch {
        cancel();
        process.exitCode = 1;
      }
    });
    const input = engine.stdin!;
    input.once('error', reject);
    input.write(JSON.stringify(call) + '\n');
    if (!watch) input.end();
  });
  if (interrupted) {
    if (!watch) process.exitCode = 130;
    else if (code !== 0) process.exitCode = 1;
    return;
  }
  if (code !== 0 || !response)
    throw new Error('Core exited unexpectedly. Use SOPHORN_DEBUG=1 for diagnostics.');
  const reply = JSON.parse(response);
  if (reply.jsonrpc !== '2.0' || reply.id !== call.id)
    throw new Error('Invalid response from Core');
  if (reply.error) throw new Error(reply.error.message);
  if (watch) return;
  console.log(JSON.stringify(reply.result));
  if (call.method === 'automation.run' && reply.result.status !== 'succeeded') process.exitCode = 1;
}

await main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Error ? error.message : 'Command failed');
  process.exitCode = 1;
});
