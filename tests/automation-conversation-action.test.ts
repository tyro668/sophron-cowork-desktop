import { orderActions } from '../src/main/automation/automation-inputs';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultAutomationActionRegistry } from '../src/main/automation/default-actions';

function fixture() {
  const startSession = vi.fn(async () => ({
    session: { id: 's', title: 'Example' },
    turn: { turnId: 't' },
  }));
  const registry = createDefaultAutomationActionRegistry({
    sessionManager: { startSession } as never,
    dataPipelineStore: {} as never,
    resolveProjectCwd: (id) => (id === 'valid' ? '/project' : null),
    resolveModelRuntimeConfig: async () => null,
  });
  const emitArtifact = vi.fn();
  const action = registry.get('conversation.run')!;
  const invoke = (config: Record<string, unknown>, projectId = 'valid') =>
    action.execute(
      { ...action.defaultConfig, prompt: 'Example', completionMode: 'fire_and_forget', ...config },
      { projectId, emitArtifact } as never,
      {} as never
    );
  return { invoke, startSession, emitArtifact, registry };
}

describe('conversation runtime bindings', () => {
  it('starts new sessions with automatic review and no blanket allow rule', async () => {
    const f = fixture();
    await f.invoke({});
    expect(f.startSession).toHaveBeenCalledOnce();
    expect(f.startSession.mock.calls[0].at(-1)).toMatchObject({
      permissionPolicy: 'auto_review',
      permissionRules: [{ tool: '*', action: 'ask' }],
    });
  });
  it('never starts with fallback defaults when an explicit binding is unavailable', async () => {
    const f = fixture();
    await expect(f.invoke({ projectId: 'deleted' })).rejects.toThrow(
      'E_AUTOMATION_PROJECT_UNAVAILABLE'
    );
    await expect(f.invoke({}, 'deleted')).rejects.toThrow('E_AUTOMATION_PROJECT_UNAVAILABLE');
    await expect(f.invoke({ modelConfigSetId: 'deleted' })).rejects.toThrow(
      'E_AUTOMATION_MODEL_UNAVAILABLE'
    );
    expect(f.startSession).not.toHaveBeenCalled();
    expect(f.emitArtifact).not.toHaveBeenCalled();
  });
  it('keeps the action result without collecting an unwanted session artifact', async () => {
    const f = fixture();
    expect(await f.invoke({ collectArtifacts: false })).toEqual({ sessionId: 's', turnId: 't' });
    expect(f.emitArtifact).not.toHaveBeenCalled();
    await f.invoke({});
    expect(f.emitArtifact).toHaveBeenCalledTimes(1);
  });
  it.each(['data.raw.preview', 'data.result.preview'])(
    'rejects missing IDs on %s before retry',
    (type) => {
      const preview = fixture().registry.get(type)!;
      expect(() => preview.validate?.(preview.defaultConfig)).toThrow('E_PREVIEW_TABLE_REQUIRED');
    }
  );
});

it('does not let data bindings change session permissions, model or project', () => {
  const { registry } = fixture();
  for (const field of ['permissionPolicy', 'modelConfigSetId', 'projectId', 'prompt']) {
    expect(() =>
      orderActions(
        {
          version: 1,
          edges: [],
          nodes: [
            {
              id: 'chat',
              type: 'conversation.run',
              enabled: true,
              config: {},
              inputBindings: { [field]: { kind: 'literal', value: 'foreign' } },
            },
          ],
        },
        registry
      )
    ).toThrow('E_UNSUPPORTED_INPUT_BINDING');
  }
});
