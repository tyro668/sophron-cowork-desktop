import { EventEmitter } from 'node:events';
import type { ClientRequest, ClientRequestConstructorOptions } from 'electron';
import { expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ net: { request: vi.fn() } }));

import { createSystemFetch } from '../main/update/system-fetch';

class FakeRequest extends EventEmitter {
  abort = vi.fn();
  end = vi.fn();
}
class FakeMessage extends EventEmitter {
  statusCode = 200;
  headers: Record<string, string[] | string> = {};
}

function setup() {
  const requests: FakeRequest[] = [];
  let options: ClientRequestConstructorOptions | undefined;
  const fetcher = createSystemFetch((next) => {
    options = next;
    const request = new FakeRequest();
    requests.push(request);
    return request as unknown as ClientRequest;
  });
  return { requests, fetcher, options: () => options };
}

it('returns the manual redirect with its location instead of following it', async () => {
  const { requests, fetcher, options } = setup();
  const pending = fetcher('https://example.test/latest', { redirect: 'manual', cache: 'no-store' });
  const request = requests[0];
  expect(options()).toMatchObject({
    method: 'GET',
    url: 'https://example.test/latest',
    redirect: 'manual',
    cache: 'no-store',
  });
  expect(request.end).toHaveBeenCalledOnce();
  request.emit('redirect', 302, 'GET', 'https://github.com/owner/repo/releases/tag/v1.2.3', {});
  const response = await pending;
  expect(response.status).toBe(302);
  expect(response.headers.get('location')).toBe(
    'https://github.com/owner/repo/releases/tag/v1.2.3'
  );
});

it('streams the response body and headers', async () => {
  const { requests, fetcher } = setup();
  const pending = fetcher('https://example.test/file', { redirect: 'error' });
  const message = new FakeMessage();
  message.headers = { 'content-type': 'text/plain', 'content-length': '11' };
  requests[0].emit('response', message);
  message.emit('data', Buffer.from('hello '));
  message.emit('data', Buffer.from('world'));
  message.emit('end');
  const response = await pending;
  expect(response.status).toBe(200);
  expect(response.headers.get('content-length')).toBe('11');
  expect(await response.text()).toBe('hello world');
});

it('aborts the request and its body when the signal fires', async () => {
  const { requests, fetcher } = setup();
  const before = new AbortController();
  const first = fetcher('https://example.test/one', { redirect: 'manual', signal: before.signal });
  const firstAssertion = expect(first).rejects.toMatchObject({ name: 'AbortError' });
  before.abort();
  await firstAssertion;
  expect(requests[0].abort).toHaveBeenCalled();

  const after = new AbortController();
  const second = fetcher('https://example.test/two', { redirect: 'manual', signal: after.signal });
  requests[1].emit('response', new FakeMessage());
  const response = await second;
  const reader = response.body!.getReader();
  after.abort();
  expect(requests[1].abort).toHaveBeenCalled();
  await expect(reader.read()).rejects.toMatchObject({ name: 'AbortError' });
});

it('does not start a request when the signal is already aborted', async () => {
  const { requests, fetcher } = setup();
  const controller = new AbortController();
  controller.abort();
  await expect(
    fetcher('https://example.test/latest', { redirect: 'manual', signal: controller.signal })
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(requests).toHaveLength(0);
});

it('forwards request headers such as byte ranges', async () => {
  const { requests, fetcher, options } = setup();
  const pending = fetcher('https://example.test/pack', {
    redirect: 'error',
    headers: { Range: 'bytes=10-19' },
  });
  expect(options()).toMatchObject({ headers: { Range: 'bytes=10-19' } });
  requests[0].emit('response', new FakeMessage());
  await (await pending).body?.cancel();
});
