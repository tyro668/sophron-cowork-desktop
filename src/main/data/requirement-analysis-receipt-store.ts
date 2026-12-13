import { isDeepStrictEqual } from 'node:util';
import type { DataPipelineAuthoringRequest } from '../../shared/data-pipeline-authoring';
import { randomUUID } from 'crypto';
import type {
  AnalyzedPipelineRequirement,
  GeneratePipelineFromRequirementResult,
} from './data-command-types';

const DEFAULT_RECEIPT_TTL_MS = 30 * 60 * 1000;

export interface RequirementAnalysisReceipt {
  id: string;
  sessionId: string;
  sourceUserMessageId?: string;
  rawTableId: string;
  rawTableName: string;
  inputSchemaHash: string;
  processRequirement: string;
  analysis: AnalyzedPipelineRequirement;
  capabilityProfileVersion: string;
  createdAt: number;
  expiresAt: number;
  generatedResult?: GeneratePipelineFromRequirementResult;
  authoringRequest: DataPipelineAuthoringRequest;
  /**
   * True when this analysis re-ran on a later user message that answered an earlier ambiguous
   * analysis in the same conversation — that answer is the user's confirmation.
   */
  answersClarification?: boolean;
}

export interface RequirementAnalysisReceiptStoreOptions {
  now?: () => number;
  ttlMs?: number;
}

/**
 * Conversation-scoped, short-lived analysis receipts used to enforce the
 * analyze -> user confirmation -> generate boundary without exposing model or
 * capability internals in tool arguments.
 */
export class RequirementAnalysisReceiptStore {
  private readonly receipts = new Map<string, RequirementAnalysisReceipt>();
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options: RequirementAnalysisReceiptStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.ttlMs = options.ttlMs ?? DEFAULT_RECEIPT_TTL_MS;
  }

  create(
    input: Omit<
      RequirementAnalysisReceipt,
      | 'id'
      | 'createdAt'
      | 'expiresAt'
      | 'generatedResult'
      | 'authoringRequest'
      | 'answersClarification'
    > & { authoringRequest?: DataPipelineAuthoringRequest }
  ): RequirementAnalysisReceipt {
    this.deleteExpired();
    const createdAt = this.now();
    const previous = this.latestForSession(input.sessionId);
    const sameBindings =
      previous &&
      !previous.generatedResult &&
      previous.rawTableId === input.rawTableId &&
      previous.inputSchemaHash === input.inputSchemaHash &&
      previous.capabilityProfileVersion === input.capabilityProfileVersion &&
      previous.authoringRequest.reusePipelineId === input.authoringRequest?.reusePipelineId &&
      previous.authoringRequest.startFromNodeId === input.authoringRequest?.startFromNodeId &&
      isDeepStrictEqual(previous.authoringRequest.output, input.authoringRequest?.output) &&
      isDeepStrictEqual(previous.authoringRequest.workflow, input.authoringRequest?.workflow);
    // Replaying the identical analysis in one turn should not invalidate the user's answer.
    if (
      sameBindings &&
      previous.sourceUserMessageId === input.sourceUserMessageId &&
      previous.processRequirement === input.processRequirement &&
      isDeepStrictEqual(previous.analysis, input.analysis)
    )
      return previous;
    const answersClarification = Boolean(
      sameBindings &&
      previous.analysis.status === 'needs_confirmation' &&
      input.analysis.status === 'supported' &&
      previous.sourceUserMessageId &&
      input.sourceUserMessageId &&
      previous.sourceUserMessageId !== input.sourceUserMessageId
    );
    const receipt: RequirementAnalysisReceipt = {
      ...input,
      ...(answersClarification ? { answersClarification: true } : {}),
      // Snapshot bindings once: later turns may no longer carry the UI request.
      authoringRequest: structuredClone(
        input.authoringRequest ?? {
          id: randomUUID(),
          source: {
            location: 'local',
            tableId: input.rawTableId,
            tableName: input.rawTableName,
          },
        }
      ),
      id: randomUUID(),
      createdAt,
      expiresAt: createdAt + this.ttlMs,
    };
    this.receipts.set(receipt.id, receipt);
    return receipt;
  }

  get(id: string): RequirementAnalysisReceipt | null {
    const receipt = this.receipts.get(id);
    if (!receipt) return null;
    if (receipt.expiresAt <= this.now()) {
      this.receipts.delete(id);
      return null;
    }
    return receipt;
  }

  saveGeneratedResult(
    id: string,
    result: GeneratePipelineFromRequirementResult
  ): RequirementAnalysisReceipt | null {
    const receipt = this.get(id);
    if (!receipt) return null;
    const updated = { ...receipt, generatedResult: result };
    this.receipts.set(id, updated);
    return updated;
  }

  /** Unconfirmed analyses keep the data domain active for follow-up turns. */
  hasPendingForSession(sessionId: string): boolean {
    const latest = this.latestForSession(sessionId);
    return !!latest && !latest.generatedResult;
  }

  latestForSession(sessionId: string) {
    this.deleteExpired();
    return [...this.receipts.values()].filter((receipt) => receipt.sessionId === sessionId).at(-1);
  }

  hasSupportedForSession(sessionId: string): boolean {
    const latest = this.latestForSession(sessionId);
    return latest?.analysis.status === 'supported' && !latest.generatedResult;
  }

  deleteExpired(): void {
    const now = this.now();
    for (const [id, receipt] of this.receipts) {
      if (receipt.expiresAt <= now) this.receipts.delete(id);
    }
  }

  deleteForSession(sessionId: string): void {
    for (const [id, receipt] of this.receipts) {
      if (receipt.sessionId === sessionId) this.receipts.delete(id);
    }
  }
}
