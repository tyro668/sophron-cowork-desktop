import * as http from 'node:http';
import * as net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetch as undiciFetch } from 'undici';
import {
  parsePacProxyString,
  parseProxyUrl,
  resolveEnvProxyForUrl,
  resolveProxyForUrl,
  SystemProxyDispatcher,
} from '../src/main/network/system-proxy';
import { openProxyTunnel, probeProxyReachability } from '../src/main/network/proxy-tunnel';

const openServers: Array<{ server: net.Server | http.Server; sockets: Set<net.Socket> }> = [];

async function listenServer<T extends net.Server | http.Server>(server: T): Promise<number> {
  const sockets = new Set<net.Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  openServers.push({ server, sockets });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected TCP port');
  }
  return address.port;
}

afterEach(async () => {
  while (openServers.length > 0) {
    const { server, sockets } = openServers.pop()!;
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('parseProxyUrl & parsePacProxyString', () => {
  it('parses HTTP, HTTPS, SOCKS5, IPv6, bare host:port, and authenticated proxy URLs', () => {
    expect(parseProxyUrl('http://127.0.0.1:7890')).toEqual({
      protocol: 'http:',
      host: '127.0.0.1',
      port: 7890,
      uri: 'http://127.0.0.1:7890',
    });

    expect(parseProxyUrl('socks5h://user:p%40ss@127.0.0.1:1080')).toEqual({
      protocol: 'socks5:',
      host: '127.0.0.1',
      port: 1080,
      uri: 'socks5://user:p%40ss@127.0.0.1:1080',
      username: 'user',
      password: 'p@ss',
    });

    expect(parseProxyUrl('[::1]:7890', 'http:')).toEqual({
      protocol: 'http:',
      host: '::1',
      port: 7890,
      uri: 'http://[::1]:7890',
    });

    expect(parseProxyUrl('socks4://127.0.0.1:1080')).toBeNull();
    expect(parseProxyUrl('')).toBeNull();
  });

  it('parses Chromium PAC strings including DIRECT, fallbacks, and unsupported entries', () => {
    expect(parsePacProxyString('DIRECT')).toBeNull();
    expect(parsePacProxyString('DIRECT; PROXY 127.0.0.1:7890')).toBeNull();
    expect(
      parsePacProxyString('PROXY 127.0.0.1:7890; SOCKS5 127.0.0.1:7890; DIRECT')
    ).toMatchObject({
      protocol: 'http:',
      host: '127.0.0.1',
      port: 7890,
    });
    expect(parsePacProxyString('SOCKS4 127.0.0.1:1080; SOCKS5 127.0.0.1:7890')).toMatchObject({
      protocol: 'socks5:',
      host: '127.0.0.1',
      port: 7890,
    });
    expect(parsePacProxyString('HTTPS proxy.corp.internal:8443')).toMatchObject({
      protocol: 'https:',
      host: 'proxy.corp.internal',
      port: 8443,
    });
  });
});

describe('resolveEnvProxyForUrl & resolveProxyForUrl', () => {
  it('always bypasses loopback hosts even when env or system proxy is configured', async () => {
    const resolveSystemProxy = vi.fn(async () => 'PROXY 127.0.0.1:7890');
    const env = { HTTPS_PROXY: 'http://127.0.0.1:9999', HTTP_PROXY: 'http://127.0.0.1:9999' };

    expect(
      await resolveProxyForUrl('http://localhost:11434/v1/models', { env, resolveSystemProxy })
    ).toBeNull();
    expect(
      await resolveProxyForUrl('http://127.0.0.1:3000/health', { env, resolveSystemProxy })
    ).toBeNull();
    expect(
      await resolveProxyForUrl('https://[::1]:8443/v1', { env, resolveSystemProxy })
    ).toBeNull();
    expect(resolveSystemProxy).not.toHaveBeenCalled();
  });

  it('prefers explicit env proxies over OS system proxy and honors NO_PROXY', async () => {
    const resolveSystemProxy = vi.fn(async () => 'PROXY 127.0.0.1:7890');

    const viaEnv = await resolveProxyForUrl('https://chatgpt.com/backend-api', {
      env: { HTTPS_PROXY: 'http://127.0.0.1:8888' },
      resolveSystemProxy,
    });
    expect(viaEnv?.uri).toBe('http://127.0.0.1:8888');
    expect(resolveSystemProxy).not.toHaveBeenCalled();

    const bypassed = await resolveProxyForUrl('https://api.internal.corp/v1', {
      env: { HTTPS_PROXY: 'http://127.0.0.1:8888', NO_PROXY: '*.internal.corp' },
      resolveSystemProxy,
    });
    expect(bypassed).toBeNull();
    expect(resolveSystemProxy).not.toHaveBeenCalled();

    // Apex domain should NOT match wildcard `*.internal.corp`, but DOES match `.internal.corp`.
    expect(
      resolveEnvProxyForUrl('https://internal.corp/v1', {
        HTTPS_PROXY: 'http://127.0.0.1:8888',
        NO_PROXY: '*.internal.corp',
      }).proxy?.uri
    ).toBe('http://127.0.0.1:8888');
    expect(
      resolveEnvProxyForUrl('https://internal.corp/v1', {
        HTTPS_PROXY: 'http://127.0.0.1:8888',
        NO_PROXY: '.internal.corp',
      })
    ).toEqual({ matched: true, proxy: null });
  });

  it('falls back to OS system proxy resolver and normalizes ws/wss URLs', async () => {
    const resolveSystemProxy = vi.fn(async () => 'PROXY 127.0.0.1:7890');

    const resolved = await resolveProxyForUrl('wss://chatgpt.com/backend-api/codex/responses', {
      env: {},
      resolveSystemProxy,
    });
    expect(resolveSystemProxy).toHaveBeenCalledWith(
      'https://chatgpt.com/backend-api/codex/responses'
    );
    expect(resolved?.uri).toBe('http://127.0.0.1:7890');
  });
});

describe('openProxyTunnel & probeProxyReachability', () => {
  it('establishes an HTTP CONNECT tunnel with Proxy-Authorization and preserves pipelined bytes', async () => {
    let seenRequest = '';
    const proxyServer = net.createServer((clientSocket) => {
      clientSocket.once('data', (chunk) => {
        seenRequest = chunk.toString('utf8');
        // Send CONNECT response plus an initial tunneled payload byte sequence in the same packet.
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\nHELLO');
      });
    });
    const proxyPort = await listenServer(proxyServer);

    const socket = await openProxyTunnel(
      {
        protocol: 'http:',
        host: '127.0.0.1',
        port: proxyPort,
        uri: `http://alice:secret@127.0.0.1:${proxyPort}`,
        username: 'alice',
        password: 'secret',
      },
      'chatgpt.com',
      443,
      2000
    );

    try {
      expect(seenRequest).toContain('CONNECT chatgpt.com:443 HTTP/1.1');
      expect(seenRequest).toContain(
        `Proxy-Authorization: Basic ${Buffer.from('alice:secret').toString('base64')}`
      );
      const payload = await new Promise<string>((resolve) => {
        socket.once('data', (buf) => resolve(buf.toString('utf8')));
      });
      expect(payload).toBe('HELLO');
    } finally {
      socket.destroy();
    }
  });

  it('rejects when HTTP proxy returns a non-200 CONNECT status', async () => {
    const proxyServer = net.createServer((clientSocket) => {
      clientSocket.once('data', () => {
        clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      });
    });
    const proxyPort = await listenServer(proxyServer);

    await expect(
      openProxyTunnel(
        {
          protocol: 'http:',
          host: '127.0.0.1',
          port: proxyPort,
          uri: `http://127.0.0.1:${proxyPort}`,
        },
        'chatgpt.com',
        443,
        2000
      )
    ).rejects.toThrow('Proxy CONNECT failed (HTTP 502 Bad Gateway)');
  });

  it('establishes a SOCKS5 tunnel with username/password authentication', async () => {
    let seenHost = '';
    let seenPort = 0;
    const socksServer = net.createServer((clientSocket) => {
      let stage = 0;
      clientSocket.on('data', (rawChunk) => {
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
        if (stage === 0) {
          // Greeting -> request username/password auth (0x02)
          expect(chunk[0]).toBe(0x05);
          stage = 1;
          clientSocket.write(Buffer.from([0x05, 0x02]));
        } else if (stage === 1) {
          // Auth subnegotiation
          expect(chunk[0]).toBe(0x01);
          const ulen = chunk[1];
          const user = chunk.subarray(2, 2 + ulen).toString('utf8');
          const plen = chunk[2 + ulen];
          const pass = chunk.subarray(3 + ulen, 3 + ulen + plen).toString('utf8');
          expect(user).toBe('bob');
          expect(pass).toBe('pw');
          stage = 2;
          clientSocket.write(Buffer.from([0x01, 0x00]));
        } else if (stage === 2) {
          // CONNECT request with domain name (ATYP 0x03)
          expect(chunk[0]).toBe(0x05);
          expect(chunk[1]).toBe(0x01);
          expect(chunk[3]).toBe(0x03);
          const hostLen = chunk[4];
          seenHost = chunk.subarray(5, 5 + hostLen).toString('utf8');
          seenPort = chunk.readUInt16BE(5 + hostLen);
          stage = 3;
          // Reply success + IPv4 0.0.0.0:0 + immediate tunneled bytes
          clientSocket.write(
            Buffer.concat([
              Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]),
              Buffer.from('OK!'),
            ])
          );
        }
      });
    });
    const socksPort = await listenServer(socksServer);

    const socket = await openProxyTunnel(
      {
        protocol: 'socks5:',
        host: '127.0.0.1',
        port: socksPort,
        uri: `socks5://bob:pw@127.0.0.1:${socksPort}`,
        username: 'bob',
        password: 'pw',
      },
      'chatgpt.com',
      443,
      2000
    );

    try {
      expect(seenHost).toBe('chatgpt.com');
      expect(seenPort).toBe(443);
      const payload = await new Promise<string>((resolve) => {
        socket.once('data', (buf) => resolve(buf.toString('utf8')));
      });
      expect(payload).toBe('OK!');
    } finally {
      socket.destroy();
    }
  });

  it('probes proxy reachability for plain HTTP targets', async () => {
    const server = net.createServer((socket) => {
      socket.end();
    });
    const port = await listenServer(server);

    await expect(
      probeProxyReachability(
        {
          protocol: 'http:',
          host: '127.0.0.1',
          port,
          uri: `http://127.0.0.1:${port}`,
        },
        2000
      )
    ).resolves.toBeUndefined();
  });
});

describe('SystemProxyDispatcher', () => {
  it('routes non-loopback HTTP requests through the OS-resolved proxy and keeps loopback direct', async () => {
    const targetServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('direct-local');
    });
    const targetPort = await listenServer(targetServer);

    const proxyServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('via-http-proxy');
    });
    proxyServer.on('connect', (_req, clientSocket) => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      clientSocket.once('data', () => {
        clientSocket.end(
          'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 14\r\nConnection: close\r\n\r\nvia-http-proxy'
        );
      });
    });
    const proxyPort = await listenServer(proxyServer);

    const resolveSystemProxy = vi.fn(async () => `PROXY 127.0.0.1:${proxyPort}`);
    const dispatcher = new SystemProxyDispatcher({
      env: {},
      resolveSystemProxy,
      idleTimeoutMs: 5000,
    });

    try {
      const localRes = await undiciFetch(`http://127.0.0.1:${targetPort}/ping`, { dispatcher });
      expect(await localRes.text()).toBe('direct-local');
      expect(resolveSystemProxy).not.toHaveBeenCalled();

      const proxiedRes = await undiciFetch('http://chatgpt.com/backend-api', { dispatcher });
      expect(await proxiedRes.text()).toBe('via-http-proxy');
      expect(resolveSystemProxy).toHaveBeenCalledWith('http://chatgpt.com/backend-api');
    } finally {
      await dispatcher.close();
    }
  });
});
