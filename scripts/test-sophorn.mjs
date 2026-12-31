import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { statSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import xlsx from 'xlsx';

const cli = resolve('dist-sophorn/cli.mjs');
const engine = resolve('dist-sophorn/engine.mjs');
const call = (method, params = {}, id = 1) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';

// Run built artifacts with no developer account, inherited model credentials or desktop adapters.
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'sophorn-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const profile = join(cwd, 'profile');
  const env = {
    HOME: cwd,
    USERPROFILE: cwd,
    XDG_CONFIG_HOME: cwd,
    APPDATA: cwd,
    LOCALAPPDATA: cwd,
    TMPDIR: cwd,
    TEMP: cwd,
    TMP: cwd,
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    SOPHORN_HOME: profile,
  };
  const options = { cwd, env, timeout: 45000 };
  const run = (args, input, expected = 0) => {
    const result = spawnSync(process.execPath, args, { ...options, encoding: 'utf8', input });
    assert.ifError(result.error);
    assert.equal(result.status, expected, result.stderr.slice(-1000));
    return result;
  };
  const invoke = (...args) => JSON.parse(run([cli, ...args]).stdout);
  const rpc = (input, ...flags) =>
    run([...flags, engine], input)
      .stdout.trim()
      .split('\n')
      .map((s) => JSON.parse(s));
  return { cwd, profile, env, options, run, invoke, rpc };
}

test('bad requests never open storage; no implicit Desktop profile migration', (t) => {
  const { cwd, env, run, rpc } = fixture(t);
  for (const args of [
    ['session', 'list', 'x'],
    ['automation', 'run'],
    ['data', 'preview', 'x', '201'],
    ['data', 'preview', 'x', '1', '-1'],
  ])
    run([cli, ...args], undefined, 2);
  assert.deepEqual(
    rpc('bad\n' + call('shell.openExternal') + call('project.list', { random: true })).map(
      (x) => x.error.code
    ),
    [-32700, -32600, -32600]
  );
  assert.deepEqual(readdirSync(cwd), []);
  env.SOPHORN_HOME = cwd;
  writeFileSync(join(cwd, 'cowork.db'), 'untouched');
  assert.match(run([cli, 'session', 'list'], undefined, 1).stderr, /SOPHORN_HOME/);
  assert.deepEqual(readdirSync(cwd), ['cowork.db']);
  assert.equal(readFileSync(join(cwd, 'cowork.db'), 'utf8'), 'untouched');
});

test('separate CLI processes persist projects and sessions; search uses shipped Node worker', (t) => {
  const { cwd, invoke } = fixture(t);
  const project = invoke('project', 'create', cwd, 'Project');
  const draft = invoke('session', 'create', project.id, 'Test draft');
  assert.equal(draft.projectId, project.id);
  assert.equal(invoke('session', 'list')[0].id, draft.id);
  assert.equal(invoke('session', 'search', 'draft')[0].sessionId, draft.id);
});

test('CSV, Excel, SQL preview, scheduled and manual tasks, events, single writer and clean restart', async (t) => {
  const { cwd, run, rpc, options, invoke } = fixture(t);
  writeFileSync(join(cwd, 'numbers.csv'), 'name,price\na,12.5\nb,22.5\n');
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(
    workbook,
    xlsx.utils.aoa_to_sheet([
      ['name', 'amount'],
      ['abc', 17],
    ]),
    'Sheet1'
  );
  writeFileSync(
    join(cwd, 'sample.xlsx'),
    xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' })
  );
  const [
    {
      result: { id },
    },
    { result: excel },
  ] = rpc(
    call('data.import', { filePath: 'numbers.csv' }) +
      call('data.import', { filePath: 'sample.xlsx' }, 2)
  );
  assert.equal(invoke('data', 'preview', excel.id).rows[0].amount, '17');
  assert.equal(invoke('data', 'preview', id, '1', '1').rows[0].price, 22.5);
  const flow = `source src = @id('local:raw/${id}')\nsrc | sql '''SELECT sum(price) as total FROM input''' | write @new('subtotal')`;
  writeFileSync(join(cwd, 'sum.jflow'), flow);
  assert.equal(invoke('data', 'flow', 'sum.jflow').preview.rows[0].total, 35);
  const manual = invoke('automation', 'create-preview', id, 'Manual');
  assert.equal(invoke('automation', 'run', manual.id).status, 'succeeded');
  const scheduled = invoke('automation', 'schedule-preview', id, 'Once', '2');
  const child = spawn(process.execPath, [engine], options);
  child.stderr.resume();
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const row = await lines.next();
    assert.equal(row.done, false);
    return JSON.parse(row.value);
  };
  try {
    child.stdin.write(call('automation.watch'));
    assert.equal((await next()).result, true);
    assert.match(run([cli, 'session', 'list'], undefined, 1).stderr, /locked/);
    const event = await next();
    assert.equal(event.method, 'automation.completed');
    assert.equal(event.params.automationId, scheduled.id);
    assert.equal(event.params.status, 'succeeded');
  } finally {
    child.stdin.end();
    assert.deepEqual(await exited, [0, null]);
  }
  assert.equal(invoke('automation', 'runs', scheduled.id).length, 1);
});

test('OpenAI-compatible streaming response via mocked fetch; no live provider or stored key', (t) => {
  const { cwd, env, rpc } = fixture(t);
  const mock = join(cwd, 'provider.cjs');
  writeFileSync(
    mock,
    `global.fetch=async(url,options)=>{
    const request=JSON.parse(options.body);
    if(String(url)!=='https://example.invalid/v1/chat/completions'||request.model!=='fixture-model'||!request.stream) throw Error('wrong request');
    const chunk={id:'fixture',created:1,model:request.model,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:'fixture-response'},finish_reason:'stop'}]};
    return new Response('data: '+JSON.stringify(chunk)+'\\n\\ndata: [DONE]\\n\\n',{headers:{'content-type':'text/event-stream'}});
  };`
  );
  env.SOPHORN_AI_BASE_URL = 'https://example.invalid/v1';
  env.SOPHORN_AI_MODEL = 'fixture-model';
  env.SOPHORN_AI_KEY = crypto.randomUUID();
  const [response] = rpc(call('ai.ask', { prompt: 'test' }), '--require', mock);
  assert.equal(response.result?.text, 'fixture-response');
  assert.ok(!JSON.stringify(response).includes(env.SOPHORN_AI_KEY));
});

test('Core API: exclusive lock survives concurrent opens but releases on crash; no calls after close', (t) => {
  const { cwd, profile, invoke, run } = fixture(t);
  const file = join(cwd, 'library.mjs');
  writeFileSync(
    file,
    `import assert from 'node:assert/strict';
    import {openCore} from '${pathToFileURL(resolve('dist-sophorn/core.mjs')).href}';
    const api=await openCore();
    const list=()=>api.execute(${call('data.sources').trim()});
    assert.deepEqual(await list(),[]);
    if(process.argv.includes('crash')) process.exit(43);
    await assert.rejects(api.execute({...${call('project.list').trim()}, extra:true}));
    const closing=api.close();
    await assert.rejects(list(),/closing/);
    await closing;
    await api.close();
    await assert.rejects(list(),/closing/);
    await assert.rejects(openCore(),/lifetime/);
  `
  );
  run([file, 'crash'], undefined, 43);
  run([file]);
  assert.deepEqual(invoke('project', 'list'), []);
  if (process.platform !== 'win32') assert.equal(statSync(profile).mode & 0o077, 0);
});

test('Interrupting an active model request aborts fetch, drains and immediately permits reopening', (t) => {
  const { cwd, env, invoke, run } = fixture(t);
  const mock = join(cwd, 'cancel.cjs');
  writeFileSync(
    mock,
    `global.fetch=async(url,{signal})=>{
    const keepAlive=setTimeout(()=>process.exit(44),8000);
    return new Promise((_,reject)=>{
      signal.addEventListener('abort',()=>{
        clearTimeout(keepAlive);
        require('node:fs').writeFileSync('aborted','yes');
        reject(signal.reason);
      },{once:true});
      setImmediate(()=>process.emit('SIGTERM'));
    });
  };`
  );
  env.SOPHORN_AI_BASE_URL = 'https://example.invalid/v1';
  env.SOPHORN_AI_MODEL = 'fixture-model';
  env.SOPHORN_AI_KEY = crypto.randomUUID();
  run(['--require', mock, engine], call('ai.ask', { prompt: 'test' }));
  assert.equal(readFileSync(join(cwd, 'aborted'), 'utf8'), 'yes');
  assert.deepEqual(invoke('session', 'list'), []);
});

test('a shared read lock during startup does not block the single writer slot', (t) => {
  const { profile, invoke } = fixture(t);
  assert.deepEqual(invoke('project', 'list'), []);
  // Hold the shared lock that another SQLite opener briefly acquires.
  const reader = new Database(join(profile, '.sophorn-core-v1', 'writer.sqlite'), {
    readonly: true,
    fileMustExist: true,
  });
  try {
    reader.exec('BEGIN; SELECT count(*) FROM sqlite_schema');
    assert.deepEqual(invoke('project', 'list'), []);
  } finally {
    reader.close();
  }
});

test('two first launches admit exactly one writer; the loser can retry after EOF', async (t) => {
  const { options, invoke } = fixture(t);
  const clients = Array.from({ length: 2 }, () => {
    const child = spawn(process.execPath, [engine], options);
    child.stderr.resume();
    const exited = once(child, 'exit');
    const lines = createInterface({ input: child.stdout });
    const reply = once(lines, 'line', { signal: AbortSignal.timeout(45000) });
    return { child, exited, reply };
  });
  try {
    for (const { child } of clients) child.stdin.write(call('project.list'));
    const replies = await Promise.all(
      clients.map(async ({ reply }) => JSON.parse((await reply)[0]))
    );
    assert.equal(replies.filter((r) => Array.isArray(r.result)).length, 1);
    assert.match(replies.find((r) => r.error)?.error.message ?? '', /Profile locked/);
  } finally {
    for (const { child } of clients) child.stdin.end();
    for (const { exited } of clients) assert.deepEqual(await exited, [0, null]);
  }
  assert.deepEqual(invoke('project', 'list'), []);
});

test('provider failure reports only a status, never the echoed key or response body', (t) => {
  const { cwd, env, run } = fixture(t);
  const mock = join(cwd, 'deny.cjs');
  writeFileSync(
    mock,
    `global.fetch=async()=>new Response(JSON.stringify({error:{message:'private-response '+process.env.SOPHORN_AI_KEY}}),{status:401,headers:{'content-type':'application/json'}});`
  );
  env.SOPHORN_AI_BASE_URL = 'https://example.invalid/v1';
  env.SOPHORN_AI_MODEL = 'fixture-model';
  env.SOPHORN_AI_KEY = crypto.randomUUID();
  env.SOPHORN_DEBUG = '1';
  const { stdout, stderr } = run(['--require', mock, engine], call('ai.ask', { prompt: 'test' }));
  assert.ok(!(stdout + stderr).includes(env.SOPHORN_AI_KEY));
  assert.ok(!(stdout + stderr).includes('private-response'));
  assert.equal(JSON.parse(stdout).error.message, 'Model request failed (HTTP 401)');
});

// Windows child.kill() terminates the process instead of delivering a console
// Ctrl-C. On that platform exercise the actual IPC cancellation at engine level.
test('watch cancellation drains the child, exits cleanly and releases the profile', async (t) => {
  const { options, invoke } = fixture(t);
  const windows = process.platform === 'win32';
  const child = windows
    ? spawn(process.execPath, [engine], { ...options, stdio: ['pipe', 'pipe', 'pipe', 'ipc'] })
    : spawn(process.execPath, [cli, 'automation', 'watch'], options);
  const exited = once(child, 'exit');
  let diagnostics = '';
  child.stderr.on('data', (data) => {
    diagnostics += data;
  });
  try {
    const source = windows ? child : createInterface({ input: child.stdout });
    const ready = once(source, windows ? 'message' : 'line', {
      signal: AbortSignal.timeout(30000),
    });
    if (windows) child.stdin.write(call('automation.watch'));
    assert.equal(JSON.parse((await ready)[0]).result, true);
    if (windows) child.send('cancel');
    else child.kill('SIGINT');
    assert.deepEqual(await exited, [0, null], diagnostics.slice(-500));
    assert.deepEqual(invoke('automation', 'list'), []);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
});

test('stopping watch drains all due previews exactly once before unlocking storage', async (t) => {
  const { cwd, rpc, options } = fixture(t);
  writeFileSync(join(cwd, 'sample.csv'), 'item,amount\na,17\nb,25\n');
  const [{ result: table }] = rpc(call('data.import', { filePath: 'sample.csv' }));
  const tasks = rpc(
    Array.from({ length: 8 }, (_, i) =>
      call('automation.schedulePreview', { id: table.id, name: `due-${i}`, seconds: 2 }, i + 1)
    ).join('')
  ).map(({ result }) => result.id);
  // Even the last task must already be due at the first tick. Shutdown should
  // finish this batch, not start any later ones.
  await new Promise((resolve) => setTimeout(resolve, 2100));
  const child = spawn(process.execPath, [engine], options);
  const exited = once(child, 'exit');
  child.stderr.resume();
  const completed = [];
  try {
    child.stdin.write(call('automation.watch'));
    for await (const line of createInterface({ input: child.stdout })) {
      const reply = JSON.parse(line);
      if (reply.id === 1) {
        assert.equal(reply.result, true);
        continue;
      }
      assert.equal(reply.method, 'automation.completed');
      completed.push(reply.params.automationId);
      if (completed.length === 1) child.stdin.end();
    }
    assert.deepEqual(await exited, [0, null]);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  assert.deepEqual(completed.sort(), [...tasks].sort());
  const [preview, ...history] = rpc(
    call('data.preview', { id: table.id }) +
      tasks.map((id, i) => call('automation.runs', { id }, i + 2)).join('')
  );
  assert.deepEqual(
    preview.result.rows.map((row) => row.amount),
    ['17', '25']
  );
  assert.equal(history.length, tasks.length);
  for (const { result } of history)
    assert.deepEqual(
      result.map((r) => r.status),
      ['succeeded']
    );
});
