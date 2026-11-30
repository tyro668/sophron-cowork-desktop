import type { ProviderStreams } from '@earendil-works/pi-ai';
import { streamSimple } from '@earendil-works/pi-ai/compat';

export function createLmbpStream(
  onActivity: (signal: AbortSignal) => void
): ProviderStreams['streamSimple'] {
  return (model, context, options) => {
    const signal = options?.signal;
    if (!signal) return streamSimple(model, context, options);

    const fetchResponse = options.fetch ?? globalThis.fetch;
    return streamSimple(model, context, {
      ...options,
      fetch: async (input, init) => {
        const response = await fetchResponse(input, init);
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get('content-type')?.startsWith('text/event-stream')
        ) {
          return response;
        }

        // Pi filters out SSE pings before emitting agent events. Observe bytes as
        // the SDK reads them, so a quiet task stays live without adding chat text.
        const body = response.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              if (chunk.byteLength) onActivity(signal);
              controller.enqueue(chunk);
            },
          }),
          { signal }
        );
        return new Response(body, response);
      },
    });
  };
}
