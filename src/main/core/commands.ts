import type {
  AutomationCreateInput,
  AutomationListQuery,
  AutomationRunQuery,
} from '../../shared/automation/types';
import type {
  AgentRuntimeConfig,
  DataImportRawTableInput,
  DataPreviewRawTableInput,
} from '../../shared/contracts';
import { requireAutomationService, rescheduleAutomations } from './automation/service';
import { runPiAiOneShot } from '../agent/pi-ai-one-shot';
import { requireDataCommandService, requireDataPipelineStore } from './data/service';
import { coreContext } from './context';
import { listProjects } from './projects';
import { createProjectWorkspace } from './workdir';

/** Transport-neutral operations. IPC owns dialogs and sanitization; the CLI owns presentation. */
export const commands = {
  projects: { list: listProjects, create: createProjectWorkspace },
  sessions: {
    create(title: string, projectId: string) {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      return coreContext.sessionManager.createDraft(title, projectId);
    },
    search(query: string, limit?: number) {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      return coreContext.sessionManager.searchSessions(query, limit);
    },
    list() {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      return coreContext.sessionManager.listSessions();
    },
  },
  async ask(prompt: string, config: AgentRuntimeConfig, signal: AbortSignal) {
    const deadline = AbortSignal.timeout(120000);
    try {
      const { text, model, durationMs } = await runPiAiOneShot(prompt, '', config, {
        signal: AbortSignal.any([signal, deadline]),
      });
      return { text, model, durationMs };
    } catch (error) {
      if (deadline.aborted) throw new Error('Model request timed out', { cause: error });
      throw error;
    }
  },
  data: {
    async previewFlow(workflowDsl: string, previewRows: number) {
      const store = requireDataPipelineStore();
      const pipeline = await store.createPipeline({ name: `Preview ${crypto.randomUUID()}` });
      try {
        const { preview, diagnostics } = await requireDataCommandService().runPipeline({
          pipelineId: pipeline.id,
          workflowDsl,
          previewRows,
          mode: 'temporary',
          saveWorkflow: false,
        });
        return { preview, diagnostics };
      } finally {
        await store.deletePipeline(pipeline.id);
      }
    },
    sources: () => requireDataPipelineStore().listRawSources(),
    import: (input: DataImportRawTableInput) => requireDataPipelineStore().importRawTable(input),
    preview: (input: DataPreviewRawTableInput) => requireDataPipelineStore().previewRawTable(input),
  },
  automations: {
    startScheduler() {
      if (!coreContext.automationScheduler) throw new Error('Scheduler not initialized');
      coreContext.automationScheduler.start();
    },
    stopScheduler() {
      coreContext.automationScheduler?.stop();
    },
    async drainScheduler() {
      await coreContext.automationScheduler?.stopAndDrain();
    },
    create(input: AutomationCreateInput) {
      const result = requireAutomationService().create(input);
      rescheduleAutomations();
      return result;
    },
    list: (query?: AutomationListQuery) => requireAutomationService().list(query),
    runs: (id: string, query?: AutomationRunQuery) =>
      requireAutomationService().listRuns(id, query),
    run: (id: string) => requireAutomationService().runNow(id),
  },
};
