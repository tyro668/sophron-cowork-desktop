import type { Automation, AutomationRun } from '../../shared/automation/types';
import type {
  CloudDatasourceState,
  DataPipeline,
  ServerEvent,
  Session,
} from '../../shared/contracts';

type Outputs = {
  'server-event':
    ServerEvent | { type: 'mcp:tools-refresh-error'; payload: { serverId: string; error: string } };
  'cloudDatasource.state': CloudDatasourceState;
  'session.completed': Session;
  'automation.completed': { automation: Automation; run: AutomationRun };
  'pipeline.completed': DataPipeline;
};

export type CoreOutput = { [K in keyof Outputs]: { type: K; payload: Outputs[K] } }[keyof Outputs];
const listeners = new Set<(event: CoreOutput) => void>();

export function subscribe(listener: (event: CoreOutput) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publish<K extends keyof Outputs>(type: K, payload: Outputs[K]): void {
  for (const listener of listeners) {
    try {
      listener({ type, payload } as CoreOutput);
    } catch {
      console.warn('[Core] Output subscriber failed:', type);
    }
  }
}
