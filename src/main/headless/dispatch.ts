import { resolve } from 'node:path';
import type { Request } from '../../shared/contracts/sophorn';
import type { Automation, AutomationRun } from '../../shared/automation/types';
import type { commands } from '../core/commands';

function task({ id, name, status, enabled }: Automation) {
  return { id, name, status, enabled };
}
export function runSummary({
  id,
  automationId,
  status,
  startedAt,
  finishedAt,
  artifactCount,
}: AutomationRun) {
  return { id, automationId, status, startedAt, finishedAt, artifactCount };
}

export async function dispatch(
  api: typeof commands,
  call: Exclude<Request, { method: 'events.subscribe' | 'automation.watch' }>,
  signal: AbortSignal
) {
  switch (call.method) {
    case 'project.list':
      return api.projects.list();
    case 'project.create': {
      const result = await api.projects.create([resolve(call.params.folder)], call.params.name);
      if (!result.success || !result.project)
        throw new Error(result.error ?? 'Could not create project');
      return result.project;
    }
    case 'session.search':
      return api.sessions.search(call.params.query, call.params.limit);
    case 'session.list':
      return api.sessions.list();
    case 'session.create':
      return api.sessions.create(call.params.title, call.params.projectId);
    case 'ai.ask': {
      const {
        SOPHORN_AI_BASE_URL: baseUrl,
        SOPHORN_AI_KEY: apiKey,
        SOPHORN_AI_MODEL: model,
      } = process.env;
      if (!baseUrl?.trim() || !model?.trim() || !apiKey?.trim())
        throw new Error('Set SOPHORN_AI_BASE_URL, SOPHORN_AI_MODEL and SOPHORN_AI_KEY for ai ask');
      const url = new URL(baseUrl);
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        (url.protocol !== 'https:' &&
          !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      )
        throw new Error('Expected an HTTPS or local model endpoint');
      try {
        return await api.ask(
          call.params.prompt,
          {
            provider: 'custom',
            customProtocol: 'openai',
            model,
            baseUrl,
            apiKey,
            enableThinking: false,
            thinkingLevel: 'low',
          },
          signal
        );
      } catch (error) {
        throw modelFailure(error, signal.aborted);
      }
    }
    case 'data.flow':
      return api.data.previewFlow(call.params.workflow, call.params.limit);
    case 'data.sources':
      return (await api.data.sources()).map(({ id, name, memberIds }) => ({ id, name, memberIds }));
    case 'data.import': {
      const { id, name, sourceId } = await api.data.import({
        ...call.params,
        filePath: resolve(call.params.filePath),
      });
      return { id, name, sourceId };
    }
    case 'data.preview':
      return api.data.preview(call.params);
    case 'automation.list':
      return api.automations.list().automations.map(task);
    case 'automation.runs':
      return api.automations.runs(call.params.id).map(runSummary);
    case 'automation.schedulePreview':
    case 'automation.createPreview': {
      const { id, name } = call.params;
      const limit = 'limit' in call.params ? call.params.limit : 20;
      const trigger =
        call.method === 'automation.schedulePreview'
          ? {
              kind: 'once' as const,
              timezone: 'UTC',
              runAt: Date.now() + call.params.seconds * 1000,
            }
          : { kind: 'manual' as const, timezone: 'UTC' };
      await api.data.preview({ id, limit: 1 });
      return task(
        api.automations.create({
          name,
          trigger,
          actionGraph: {
            version: 1,
            nodes: [
              {
                id: 'preview',
                type: 'data.raw.preview',
                enabled: true,
                config: { rawTableId: id, limit },
              },
            ],
            edges: [],
          },
        })
      );
    }
    case 'automation.run': {
      const run = await api.automations.run(call.params.id);
      if (!run) throw new Error('Automation not found');
      return runSummary(run);
    }
  }
}

function modelFailure(error: unknown, aborted: boolean): Error {
  // Provider error bodies may echo credentials. Allow only known status categories.
  const detail = error instanceof Error ? error.message : '';
  const status = /(?:^|\bHTTP\s+|\bstatus[: ]+)(400|401|403|404|408|413|422|429|50[0-4])\b/i.exec(
    detail
  )?.[1];
  if (aborted) return new Error('Model request cancelled');
  if (status) return new Error(`Model request failed (HTTP ${status})`);
  if (/timeout|timed out/i.test(detail)) return new Error('Model request timed out');
  if (/ECONNREFUSED|ENOTFOUND|fetch failed/i.test(detail))
    return new Error('Model endpoint unreachable');
  return new Error('Model request failed');
}
