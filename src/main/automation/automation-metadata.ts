import { z } from 'zod';
import type {
  Automation,
  AutomationMetadataKey,
  AutomationTrigger,
  AutomationUpdateInput,
} from '../../shared/automation/types';
import {
  automationTableBindingsSchema,
  outputBindingsSchema,
} from '../../shared/automation/table-bindings';
import { dataOperationMessage } from '../utils/harness-messages';
import { normalizeAutomationTrigger } from './automation-trigger';

// Check persisted values *before* the editor's normalizers can supply defaults.
// An incomplete one-shot, for example, must never become "five minutes from now".
const timestamp = z.number().int().min(-8.64e15).max(8.64e15);
const timezone = z
  .string()
  .min(1)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  });
const windowFields = { timezone, startAt: timestamp.nullish(), endAt: timestamp.nullish() };
const times = z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1);
const triggerSchema: z.ZodType<AutomationTrigger> = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('manual'), timezone }),
    z.object({ kind: z.literal('once'), timezone, runAt: timestamp }),
    z.object({
      kind: z.literal('interval'),
      timezone,
      every: z.number().int().positive(),
      unit: z.enum(['minute', 'hour', 'day']),
      startAt: timestamp,
      endAt: timestamp.nullish(),
    }),
    z.object({ kind: z.literal('daily'), ...windowFields, times }),
    z.object({
      kind: z.literal('weekly'),
      ...windowFields,
      times,
      weekdays: z.array(z.literal([0, 1, 2, 3, 4, 5, 6])).min(1),
    }),
    z.object({
      kind: z.literal('monthly'),
      ...windowFields,
      times,
      daysOfMonth: z.array(z.number().int().min(1).max(31)),
      includeLastDay: z.boolean().optional(),
    }),
    z.object({ kind: z.literal('cron'), ...windowFields, expression: z.string().trim().min(1) }),
    z.object({
      kind: z.literal('file_change'),
      timezone,
      patterns: z.array(z.string().trim().min(1)).min(1),
      debounceMs: z.number().int().positive(),
      projectId: z.string().nullish(),
    }),
  ])
  .refine((trigger) => {
    if (trigger.kind === 'monthly' && !trigger.daysOfMonth.length && !trigger.includeLastDay)
      return false;
    if (trigger.kind === 'interval' && trigger.endAt != null && trigger.endAt <= trigger.startAt)
      return false;
    if (trigger.kind !== 'cron') return true;
    try {
      normalizeAutomationTrigger(trigger);
      return true;
    } catch {
      return false;
    }
  });

export const metadataSchemas: {
  [K in AutomationMetadataKey]: z.ZodType<NonNullable<Automation[K]>>;
} = {
  trigger: triggerSchema,
  tableBindings: automationTableBindingsSchema,
  outputBindings: outputBindingsSchema,
  failurePolicy: z.object({
    disableOnFailure: z.boolean(),
    notifyOnFailure: z.boolean(),
    retry: z.object({
      enabled: z.boolean(),
      maxAttempts: z.number().int().nonnegative(),
      backoffMs: z.number().int().nonnegative(),
    }),
  }),
  concurrencyPolicy: z.object({ overlapPolicy: z.enum(['skip', 'queue_once']) }),
  delivery: z.object({
    enabled: z.boolean(),
    channels: z.array(
      z.object({
        id: z.string(),
        type: z.enum(['feishu', 'email', 'webhook']),
        enabled: z.boolean(),
        recipient: z.string(),
        templateId: z.string().nullish(),
        maxAttachmentBytes: z.number().nullish(),
        config: z.record(z.string(), z.unknown()),
      })
    ),
    artifactPolicy: z.enum(['summary', 'links', 'attachments']),
    failureMessage: z.object({ includeRunLog: z.boolean(), includeArtifacts: z.boolean() }),
  }),
};

export function metadataError(keys: AutomationMetadataKey[]): string {
  return `E_AUTOMATION_INVALID_METADATA: ${dataOperationMessage('automationInvalidMetadata')} (${keys.join(', ')})`;
}

// Display placeholders are never valid implicit repairs. A caller must explicitly
// replace every damaged field, including the complete retry/concurrency policy.
export function assertMetadataReady(automation: Automation, patch?: AutomationUpdateInput): void {
  if (!automation.invalidMetadata) return;
  const remaining = automation.invalidMetadata.filter((key) => {
    const value = patch?.[key];
    if (key === 'delivery' && value === null) return false;
    return !metadataSchemas[key].safeParse(value).success;
  });
  if (remaining.length) throw new Error(metadataError(remaining));
}
