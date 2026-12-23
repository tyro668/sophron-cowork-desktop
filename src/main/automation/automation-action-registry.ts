import type { PipelineTableAccess } from '../data/data-command-types';
import type {
  AutomationActionDefinitionSummary,
  AutomationActionGraph,
  AutomationFailurePolicy,
  AutomationActionNode,
  AutomationArtifact,
  AutomationJsonSchema,
} from '../../shared/automation/types';

export interface AutomationRunContext {
  automationId: string;
  runId: string;
  projectId?: string | null;
  cwd?: string | null;
  now: number;
  outputs: Map<string, unknown>;
  /** Run-local guard metadata, not published to output bindings or artifacts. */
  tableAccess?: PipelineTableAccess;
  emitArtifact: (artifact: Omit<AutomationArtifact, 'id' | 'runId' | 'createdAt'>) => void;
  log: (event: AutomationRunLogEvent) => void;
}

export interface AutomationRunLogEvent {
  level: 'debug' | 'info' | 'warning' | 'error';
  message: string;
  nodeId?: string;
  timestamp?: number;
  details?: Record<string, unknown>;
}

export interface AutomationActionDefinition<
  TConfig = Record<string, unknown>,
  TResult = unknown,
> extends AutomationActionDefinitionSummary {
  defaultConfig: TConfig;
  /** Only the trusted action definition can opt in, never a saved node's config. */
  retrySafe?: boolean;
  /** Typed actions must opt in field-by-field; never populate execution settings from data. */
  bindableInputs?: readonly string[];
  outputSchema?: AutomationJsonSchema;
  validate?: (config: TConfig) => void | Promise<void>;
  execute: (
    config: TConfig,
    context: AutomationRunContext,
    node: AutomationActionNode
  ) => Promise<TResult>;
}

export class AutomationActionRegistry {
  private readonly definitions = new Map<string, AutomationActionDefinition>();

  register(definition: AutomationActionDefinition): void {
    if (this.definitions.has(definition.type)) {
      throw new Error(`Automation action already registered: ${definition.type}`);
    }
    this.definitions.set(definition.type, definition);
  }

  get(type: string): AutomationActionDefinition | null {
    return this.definitions.get(type) ?? null;
  }

  validateRetry(graph: AutomationActionGraph, retry?: AutomationFailurePolicy['retry']): void {
    if (!retry || retry.enabled === false) return;
    if (retry.enabled !== true) throw new Error('E_INVALID_RETRY: enabled must be boolean');
    if (
      !Number.isInteger(retry.maxAttempts) ||
      retry.maxAttempts < 2 ||
      retry.maxAttempts > 5 ||
      !Number.isInteger(retry.backoffMs) ||
      retry.backoffMs < 0 ||
      retry.backoffMs > 300_000
    ) {
      throw new Error('E_INVALID_RETRY: expected 2–5 total attempts and a backoff of 0–300000 ms');
    }
    const unsafe = graph.nodes.find(
      (node) => node.enabled !== false && this.get(node.type)?.retrySafe !== true
    );
    if (unsafe) {
      throw new Error(
        `E_UNSAFE_RETRY: ${unsafe.type} does not support automatic retry; disable retry to avoid duplicate side effects`
      );
    }
  }

  list(): AutomationActionDefinitionSummary[] {
    return Array.from(this.definitions.values()).map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      category: definition.category,
      icon: definition.icon,
      version: definition.version,
      configSchema: definition.configSchema,
    }));
  }
}

export function objectSchema(
  properties: AutomationJsonSchema['properties'],
  required?: string[]
): AutomationJsonSchema {
  return {
    type: 'object',
    required,
    properties,
  };
}
