import { Agent } from '@earendil-works/pi-agent-core';
import { Type } from 'typebox';
import { afterEach, expect, it, vi } from 'vitest';
import {
  AgentRunEventBridge,
  type AgentRunBridgeDeps,
} from '../src/main/agent/agent-runner-event-bridge';
import { buildSyntheticPiModel } from '../src/main/agent/pi-model-resolution';
import { createSessionModelRuntime } from '../src/main/agent/shared-auth';

const model = buildSyntheticPiModel('grok-fixture', 'lmbp', 'anthropic', 'http://127.0.0.1');
const headers = { 'Content-Type': 'text/event-stream' };
const encoder = new TextEncoder();

function frame(type: string, fields: Record<string, unknown> = {}) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
}

const start = frame('message_start', {
  message: { id: 'msg_test', model: model.id, usage: { input_tokens: 1, output_tokens: 0 } },
});

function finish(block: object, delta: object, reason: string) {
  return (
    frame('content_block_start', { index: 0, content_block: block }) +
    frame('content_block_delta', { index: 0, delta }) +
    frame('content_block_stop', { index: 0 }) +
    frame('message_delta', { delta: { stop_reason: reason } }) +
    frame('message_stop')
  );
}

function watchdog(agent: Pick<Agent, 'signal'>) {
  const controller = new AbortController();
  const bridge = new AgentRunEventBridge({
    provider: 'lmbp',
    controller,
    piSession: { agent },
    onTimeoutAbort: vi.fn(),
  } as unknown as AgentRunBridgeDeps);
  bridge.resetActivityTimeout();
  return { bridge, controller };
}

afterEach(() => vi.useRealTimers());

it('runs a late LMBP tool call exactly once and delivers the next reply after six minutes of pings', async () => {
  const runtime = await createSessionModelRuntime('lmbp', 'fixture-key', (signal) =>
    bridge.recordLmbpStreamActivity(signal)
  );
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      writer = controller;
      writer.enqueue(encoder.encode(start));
    },
  });
  const fetchResponse = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(body, { headers }))
    .mockResolvedValueOnce(
      new Response(
        start +
          finish({ type: 'text', text: '' }, { type: 'text_delta', text: 'Finished' }, 'end_turn'),
        { headers }
      )
    );
  const execute = vi.fn(async () => ({
    content: [{ type: 'text' as const, text: 'ok' }],
    details: {},
  }));
  const agent = new Agent({
    initialState: {
      model,
      tools: [
        {
          name: 'lookup',
          label: 'Lookup',
          description: 'Test lookup',
          parameters: Type.Object({}),
          execute,
        },
      ],
    },
    streamFn: (target, context, options) =>
      runtime.streamSimple(target, context, { ...options, fetch: fetchResponse }),
  });
  vi.useFakeTimers();
  const { bridge, controller } = watchdog(agent);
  controller.signal.addEventListener('abort', () => agent.abort(), { once: true });
  const started = new Promise<void>((resolve) => {
    agent.subscribe((event) => {
      bridge.resetActivityTimeout();
      if (event.type === 'message_start' && event.message.role === 'assistant') resolve();
    });
  });
  const done = agent.prompt('Use the lookup tool.');
  try {
    await started;
    expect(fetchResponse).toHaveBeenCalledOnce();
    for (let seconds = 0; seconds < 360; seconds += 15) {
      await vi.advanceTimersByTimeAsync(15_000);
      writer.enqueue(encoder.encode(frame('ping')));
    }
    expect(controller.signal.aborted).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    expect(agent.state.streamingMessage).toMatchObject({ role: 'assistant', content: [] });

    writer.enqueue(
      encoder.encode(
        finish(
          { type: 'tool_use', id: 'tool_1', name: 'lookup', input: {} },
          { type: 'input_json_delta', partial_json: '{}' },
          'tool_use'
        )
      )
    );
    writer.close();
    await done;
    expect(execute).toHaveBeenCalledOnce();
    expect(fetchResponse).toHaveBeenCalledTimes(2);
    expect(agent.state.messages.at(-1)).toMatchObject({
      role: 'assistant',
      stopReason: 'stop',
      content: [{ type: 'text', text: 'Finished' }],
    });
  } finally {
    agent.abort();
    await done;
    clearTimeout(bridge.activityTimeoutId);
  }
});

it('expires a silent request even when another request or a stopped run reports activity', async () => {
  vi.useFakeTimers();
  const foreground = new AbortController();
  const { bridge, controller } = watchdog({ signal: foreground.signal });
  await vi.advanceTimersByTimeAsync(240_000);
  bridge.recordLmbpStreamActivity(foreground.signal);
  await vi.advanceTimersByTimeAsync(240_000);
  expect(controller.signal.aborted).toBe(false);
  bridge.recordLmbpStreamActivity(new AbortController().signal);
  foreground.abort();
  bridge.recordLmbpStreamActivity(foreground.signal);
  await vi.advanceTimersByTimeAsync(59_999);
  expect(controller.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(controller.signal.aborted).toBe(true);
});

it('cancels the upstream response immediately when the user stops a quiet stream', async () => {
  const controller = new AbortController();
  let received!: () => void;
  const firstChunk = new Promise<void>((resolve) => {
    received = resolve;
  });
  const runtime = await createSessionModelRuntime('lmbp', 'fixture-key', () => received());
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(writer) {
      writer.enqueue(encoder.encode(start));
    },
    cancel,
  });
  const done = runtime.completeSimple(
    model,
    {
      messages: [{ role: 'user', content: 'Cancellation test', timestamp: 0 }],
    },
    {
      fetch: async () => new Response(body, { headers }),
      signal: controller.signal,
    }
  );
  await firstChunk;
  controller.abort();
  expect((await done).stopReason).toBe('aborted');
  expect(cancel).toHaveBeenCalledOnce();
});
