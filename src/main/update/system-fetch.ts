import { net, type ClientRequest, type ClientRequestConstructorOptions } from 'electron';
import type { ReleaseFetch } from './github-release';

type RequestFactory = (options: ClientRequestConstructorOptions) => ClientRequest;

function abortReason(signal: AbortSignal | undefined) {
  return signal?.reason ?? new DOMException('Aborted', 'AbortError');
}

type RawHeaders = Record<string, string[] | string>;

// Chromium hands repeated headers over as an array, while single values arrive as strings.
function headersOf(raw: RawHeaders): Headers {
  const headers = new Headers();
  for (const [name, values] of Object.entries(raw)) {
    if (Array.isArray(values)) for (const value of values) headers.append(name, value);
    else headers.append(name, values);
  }
  return headers;
}

// Node's fetch ignores the operating system proxy. Send update traffic through Chromium's network
// stack instead, so it uses the same system proxy settings as the app window.
export function createSystemFetch(createRequest: RequestFactory): ReleaseFetch {
  return (url, init) =>
    new Promise<Response>((resolve, reject) => {
      const { signal } = init;
      if (signal?.aborted) {
        reject(abortReason(signal));
        return;
      }
      const request = createRequest({
        method: 'GET',
        url,
        redirect: 'manual',
        cache: init.cache === 'no-store' ? 'no-store' : 'default',
        useSessionCookies: false,
        ...(init.headers ? { headers: init.headers } : {}),
      });
      let settled = false;
      let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
      const stopListening = () => signal?.removeEventListener('abort', onAbort);
      const failStream = (reason: unknown) => {
        const target = controller;
        controller = undefined;
        stopListening();
        try {
          target?.error(reason);
        } catch {
          // The stream has already closed.
        }
      };
      const onAbort = () => {
        const reason = abortReason(signal);
        request.abort();
        if (!settled) {
          settled = true;
          stopListening();
          reject(reason);
        } else {
          failStream(reason);
        }
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const settle = (response: Response) => {
        if (settled) return false;
        settled = true;
        resolve(response);
        return true;
      };

      request.on('redirect', (status, _method, location, rawHeaders) => {
        if (settled) return;
        const headers = headersOf(rawHeaders);
        headers.set('location', location);
        stopListening();
        settle(new Response(null, { status, headers }));
      });
      request.on('response', (message) => {
        if (settled) return;
        const headers = headersOf(message.headers);
        const status = message.statusCode;
        if (status === 204 || status === 304) {
          message.on('data', () => undefined);
          message.on('end', () => undefined);
          stopListening();
          settle(new Response(null, { status, headers }));
          return;
        }
        const body = new ReadableStream<Uint8Array>({
          start(stream) {
            controller = stream;
            message.on('data', (chunk: Buffer) => {
              try {
                stream.enqueue(new Uint8Array(chunk));
              } catch (error) {
                failStream(error);
              }
            });
            message.on('end', () => {
              if (!controller) return;
              controller = undefined;
              stopListening();
              stream.close();
            });
            message.on('error', (error) => failStream(error));
            message.on('aborted', () => failStream(new Error('Response aborted')));
          },
          cancel() {
            request.abort();
            failStream(new Error('Response cancelled'));
          },
        });
        if (!settle(new Response(body, { status, headers }))) void body.cancel();
      });
      request.on('error', (error) => {
        if (!settled) {
          settled = true;
          stopListening();
          reject(error);
        } else {
          failStream(error);
        }
      });
      request.end();
    });
}
export const systemFetch: ReleaseFetch = createSystemFetch((options) => net.request(options));
