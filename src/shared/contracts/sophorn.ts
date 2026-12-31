import { z } from 'zod';

const text = z.string().trim().min(1).max(4096);
const id = text.max(256);
const size = z.int().min(1).max(200);
const empty = z.strictObject({});
const byId = z.strictObject({ id });

/** The stdio protocol is a deliberately small allowlist, not a bridge to arbitrary renderer IPC. */
const envelope = z.strictObject({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.int(), z.string().min(1).max(256)]),
});
export const request = z.discriminatedUnion('method', [
  envelope.extend({ method: z.literal('project.list'), params: empty }),
  envelope.extend({
    method: z.literal('project.create'),
    params: z.strictObject({ folder: text, name: text.optional() }),
  }),
  envelope.extend({
    method: z.literal('session.search'),
    params: z.strictObject({ query: text, limit: z.int().min(1).max(100).default(40) }),
  }),
  envelope.extend({ method: z.literal('session.list'), params: empty }),
  envelope.extend({
    method: z.literal('session.create'),
    params: z.strictObject({ projectId: id, title: text }),
  }),
  envelope.extend({
    method: z.literal('ai.ask'),
    params: z.strictObject({ prompt: z.string().trim().min(1).max(64000) }),
  }),
  envelope.extend({
    method: z.literal('data.flow'),
    params: z.strictObject({
      workflow: z.string().trim().min(1).max(262144),
      limit: size.default(20),
    }),
  }),
  envelope.extend({ method: z.literal('data.sources'), params: empty }),
  envelope.extend({
    method: z.literal('data.import'),
    params: z.strictObject({ filePath: text, name: text.optional() }),
  }),
  envelope.extend({
    method: z.literal('data.preview'),
    params: z.strictObject({
      id,
      limit: size.default(20),
      offset: z.int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    }),
  }),
  envelope.extend({ method: z.literal('automation.watch'), params: empty }),
  envelope.extend({
    method: z.literal('automation.schedulePreview'),
    params: z.strictObject({ id, name: text, seconds: z.int().min(1).max(31536000) }),
  }),
  envelope.extend({ method: z.literal('automation.list'), params: empty }),
  envelope.extend({
    method: z.literal('automation.createPreview'),
    params: z.strictObject({ id, name: text, limit: size.default(20) }),
  }),
  envelope.extend({ method: z.literal('automation.runs'), params: byId }),
  envelope.extend({ method: z.literal('automation.run'), params: byId }),
  envelope.extend({ method: z.literal('events.subscribe'), params: empty }),
]);
export type Request = z.output<typeof request>;
