import type { AutomationActionGraph, AutomationActionNode } from '../../shared/automation/types';
import type { AutomationActionRegistry } from './automation-action-registry';

const contextKeys = ['automationId', 'runId', 'projectId'] as const;
type BindingContext = Record<(typeof contextKeys)[number], string | null>;
function validKey(key: string) {
  return (
    typeof key === 'string' &&
    !!key.trim() &&
    !Object.hasOwn(Object.prototype, key) &&
    key !== 'prototype'
  );
}

function isRecord(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Check the JSON shape before normalization. In particular, dropping invalid
// edges would turn dependent actions into independent, executable roots.
export function isReadableActionGraph(
  graph: AutomationActionGraph | null
): graph is AutomationActionGraph {
  return (
    graph?.version === 1 &&
    !graph.invalid &&
    Array.isArray(graph.nodes) &&
    Array.isArray(graph.edges) &&
    graph.nodes.every(
      (node) =>
        typeof node?.id === 'string' &&
        typeof node.type === 'string' &&
        (node.enabled === undefined || typeof node.enabled === 'boolean') &&
        isRecord(node.config) &&
        (node.inputBindings === undefined ||
          (isRecord(node.inputBindings) && Object.values(node.inputBindings).every(isRecord)))
    ) &&
    graph.edges.every(
      (edge) => typeof edge?.sourceNodeId === 'string' && typeof edge.targetNodeId === 'string'
    )
  );
}

/** Validate before saving and again before any action in a stored plan can have side effects. */
export function orderActions(
  graph: AutomationActionGraph,
  registry: AutomationActionRegistry
): { nodes: AutomationActionNode[]; outgoing: ReadonlyMap<string, readonly string[]> } {
  if (!isReadableActionGraph(graph)) {
    throw new Error('E_AUTOMATION_INVALID_GRAPH: expected nodes and edges');
  }
  const { nodes } = graph;
  // Validate identities before building dependencies. Otherwise a Map can hide
  // a duplicate while the execution queue still contains both actions.
  const byId = new Map<string, AutomationActionNode>();
  for (const node of nodes) {
    if (typeof node?.id !== 'string' || !node.id.trim()) {
      throw new Error('E_AUTOMATION_INVALID_NODE: action ID must be a non-empty string');
    }
    if (byId.has(node.id)) {
      throw new Error(`E_AUTOMATION_DUPLICATE_NODE: ${node.id}`);
    }
    byId.set(node.id, node);
  }
  const edges: { sourceNodeId: string; targetNodeId: string }[] = [...graph.edges];
  for (const node of nodes) {
    const action = registry.get(node.type);
    if (!action) throw new Error(`Automation action is not registered: ${node.type}`);
    if (!node.inputBindings) continue;
    // A free-form action has no declared fields or defaults. Even then bindings may
    // add arguments, not replace saved settings. All built-ins have a typed schema.
    const open =
      !Object.keys(action.configSchema.properties).length &&
      !Object.keys(action.defaultConfig).length;
    for (const [key, ref] of Object.entries(node.inputBindings)) {
      const allowed =
        action.bindableInputs?.includes(key) ?? (open && !Object.hasOwn(node.config, key));
      if (!validKey(key) || !allowed)
        throw new Error(`E_UNSUPPORTED_INPUT_BINDING: ${node.type}.${key}`);
      if (ref?.kind === 'node_output' && byId.has(ref.nodeId) && validKey(ref.outputKey)) {
        edges.push({ sourceNodeId: ref.nodeId, targetNodeId: node.id });
      } else if (ref?.kind === 'automation_context' && contextKeys.some((k) => k === ref.key)) {
        continue;
      } else if (
        ref?.kind !== 'literal' ||
        !Object.hasOwn(ref, 'value') ||
        ref.value === undefined
      ) {
        throw new Error(`E_INVALID_INPUT_BINDING: ${node.id}.${key}`);
      }
    }
  }
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    if (!byId.has(edge?.sourceNodeId) || !byId.has(edge?.targetNodeId)) {
      throw new Error(`E_AUTOMATION_DANGLING_EDGE: ${edge?.sourceNodeId} -> ${edge?.targetNodeId}`);
    }
    incoming.set(edge.targetNodeId, (incoming.get(edge.targetNodeId) ?? 0) + 1);
    outgoing.set(edge.sourceNodeId, [
      ...(outgoing.get(edge.sourceNodeId) ?? []),
      edge.targetNodeId,
    ]);
  }
  const queue = nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0);
  const sorted: AutomationActionNode[] = [];
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node) continue;
    sorted.push(node);
    for (const target of outgoing.get(node.id) ?? []) {
      const nextIncoming = (incoming.get(target) ?? 0) - 1;
      incoming.set(target, nextIncoming);
      if (nextIncoming === 0) {
        const targetNode = byId.get(target);
        if (targetNode) queue.push(targetNode);
      }
    }
  }
  if (sorted.length !== nodes.length)
    throw new Error('E_AUTOMATION_CYCLE: action dependencies must be acyclic');
  return { nodes: sorted, outgoing };
}

export function bindActionInputs(
  node: AutomationActionNode,
  outputs: ReadonlyMap<string, unknown>,
  context: BindingContext
) {
  if (!node.inputBindings) return node.config;
  const config = { ...node.config };
  for (const [key, ref] of Object.entries(node.inputBindings)) {
    if (ref.kind === 'literal') config[key] = ref.value;
    else if (ref.kind === 'automation_context')
      config[key] = context[ref.key as keyof BindingContext];
    else {
      const source = outputs.get(ref.nodeId);
      if (source == null || typeof source !== 'object' || !Object.hasOwn(source, ref.outputKey)) {
        throw new Error(`E_MISSING_ACTION_OUTPUT: ${ref.nodeId}.${ref.outputKey}`);
      }
      config[key] = (source as Record<string, unknown>)[ref.outputKey];
    }
    if (
      config[key] === undefined ||
      (key === 'limit' && (!Number.isSafeInteger(config[key]) || Number(config[key]) < 1))
    ) {
      throw new Error(`E_INVALID_INPUT_BINDING: ${node.id}.${key}`);
    }
  }
  return config;
}
