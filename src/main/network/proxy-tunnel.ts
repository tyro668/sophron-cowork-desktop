/**
 * @module main/network/proxy-tunnel
 *
 * Establishes raw TCP tunnels through HTTP, HTTPS, or SOCKS5 proxies so
 * connection diagnostics can verify TCP reachability and TLS handshakes
 * through the same proxy path as actual API requests.
 */
import * as net from 'net';
import * as tls from 'tls';
import type { ResolvedProxy } from './system-proxy';

const MAX_HTTP_CONNECT_HEADER_BYTES = 16 * 1024;
const HTTP_HEADER_DELIMITER = Buffer.from('\r\n\r\n');

const SOCKS5_REPLY_ERRORS: Record<number, string> = {
  0x01: 'General SOCKS server failure',
  0x02: 'Connection not allowed by ruleset',
  0x03: 'Network unreachable',
  0x04: 'Host unreachable',
  0x05: 'Connection refused',
  0x06: 'TTL expired',
  0x07: 'Command not supported',
  0x08: 'Address type not supported',
};

function formatAuthority(host: string, port: number): string {
  const normalized = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (/[\r\n]/.test(normalized)) {
    throw new Error('Invalid target host');
  }
  return normalized.includes(':') ? `[${normalized}]:${port}` : `${normalized}:${port}`;
}

function buildBasicProxyAuthHeader(proxy: ResolvedProxy): string | null {
  if (!proxy.username && !proxy.password) {
    return null;
  }
  const credentials = `${proxy.username ?? ''}:${proxy.password ?? ''}`;
  return `Basic ${Buffer.from(credentials).toString('base64')}`;
}

function connectToProxySocket(proxy: ResolvedProxy, timeoutMs: number): Promise<net.Socket> {
  return new Promise<net.Socket>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, socket?: net.Socket) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error || !socket) {
        activeSocket.destroy();
        reject(error ?? new Error('Failed to connect to proxy'));
        return;
      }
      activeSocket.removeAllListeners('error');
      activeSocket.removeAllListeners('timeout');
      activeSocket.setTimeout(0);
      resolve(socket);
    };

    const timer = setTimeout(() => {
      finish(new Error(`Proxy ${proxy.host}:${proxy.port}: Connection timed out`));
    }, timeoutMs);

    const activeSocket: net.Socket =
      proxy.protocol === 'https:'
        ? tls.connect(
            {
              host: proxy.host,
              port: proxy.port,
              ...(net.isIP(proxy.host) === 0 ? { servername: proxy.host } : {}),
            },
            () => {
              const tlsSocket = activeSocket as tls.TLSSocket;
              if (!tlsSocket.authorized && tlsSocket.authorizationError) {
                finish(new Error(`Proxy TLS error: ${String(tlsSocket.authorizationError)}`));
                return;
              }
              finish(undefined, tlsSocket);
            }
          )
        : net.createConnection({ host: proxy.host, port: proxy.port }, () => {
            finish(undefined, activeSocket);
          });

    activeSocket.once('error', (error) => {
      finish(new Error(`Proxy ${proxy.host}:${proxy.port}: ${error.message}`));
    });
  });
}

function performHttpConnectHandshake(
  socket: net.Socket,
  proxy: ResolvedProxy,
  targetHost: string,
  targetPort: number,
  timeoutMs: number
): Promise<net.Socket> {
  return new Promise<net.Socket>((resolve, reject) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener('readable', onReadable);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      socket.removeListener('end', onClose);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.destroy();
      reject(error);
    };

    const succeed = (leftover: Buffer) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (leftover.length > 0) {
        socket.unshift(leftover);
      }
      resolve(socket);
    };

    const timer = setTimeout(() => {
      fail(new Error('Connection timed out'));
    }, timeoutMs);

    const onError = (error: Error) => {
      fail(new Error(`Proxy ${proxy.host}:${proxy.port}: ${error.message}`));
    };

    const onClose = () => {
      fail(new Error(`Proxy ${proxy.host}:${proxy.port} closed before CONNECT completed`));
    };

    const onReadable = () => {
      let chunk: Buffer | null;
      while ((chunk = socket.read() as Buffer | null) !== null) {
        chunks.push(chunk);
        totalBytes += chunk.length;
        if (totalBytes > MAX_HTTP_CONNECT_HEADER_BYTES) {
          fail(new Error('Proxy CONNECT response headers too large'));
          return;
        }

        const buffer = Buffer.concat(chunks, totalBytes);
        const headerEnd = buffer.indexOf(HTTP_HEADER_DELIMITER);
        if (headerEnd === -1) {
          continue;
        }

        const headerText = buffer.subarray(0, headerEnd).toString('latin1');
        const statusLine = headerText.split('\r\n', 1)[0] ?? '';
        const match = /^HTTP\/\d+\.\d+\s+(\d{3})(?:\s+(.*))?$/.exec(statusLine);
        if (!match) {
          fail(new Error(`Invalid proxy CONNECT response: ${statusLine || '(empty)'}`));
          return;
        }

        const statusCode = Number.parseInt(match[1], 10);
        const statusReason = match[2]?.trim();
        if (statusCode !== 200) {
          const detail = statusReason ? `${statusCode} ${statusReason}` : String(statusCode);
          fail(new Error(`Proxy CONNECT failed (HTTP ${detail})`));
          return;
        }

        const leftover = buffer.subarray(headerEnd + HTTP_HEADER_DELIMITER.length);
        succeed(leftover);
        return;
      }
    };

    socket.on('readable', onReadable);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once('end', onClose);

    const authority = formatAuthority(targetHost, targetPort);
    const lines = [
      `CONNECT ${authority} HTTP/1.1`,
      `Host: ${authority}`,
      'Proxy-Connection: Keep-Alive',
    ];
    const authHeader = buildBasicProxyAuthHeader(proxy);
    if (authHeader) {
      lines.push(`Proxy-Authorization: ${authHeader}`);
    }
    lines.push('', '');
    socket.write(lines.join('\r\n'));
  });
}

class SocketByteReader {
  private buffer: Buffer = Buffer.alloc(0);
  private waiters: Array<{
    needed: number;
    resolve: (data: Buffer) => void;
    reject: (error: Error) => void;
  }> = [];
  private closedError: Error | null = null;

  constructor(private readonly socket: net.Socket) {
    this.socket.on('readable', this.onReadable);
    this.socket.once('error', this.onError);
    this.socket.once('close', this.onClose);
    this.socket.once('end', this.onClose);
  }

  private onReadable = (): void => {
    let chunk: Buffer | null;
    while ((chunk = this.socket.read() as Buffer | null) !== null) {
      this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
      this.flush();
    }
  };

  private onError = (error: Error): void => {
    this.failAll(error);
  };

  private onClose = (): void => {
    this.failAll(new Error('SOCKS5 proxy closed connection unexpectedly'));
  };

  private flush(): void {
    while (this.waiters.length > 0 && this.buffer.length >= this.waiters[0].needed) {
      const waiter = this.waiters.shift()!;
      const slice = this.buffer.subarray(0, waiter.needed);
      this.buffer = this.buffer.subarray(waiter.needed);
      waiter.resolve(slice);
    }
  }

  private failAll(error: Error): void {
    if (this.closedError) return;
    this.closedError = error;
    const pending = this.waiters.splice(0);
    for (const waiter of pending) {
      waiter.reject(error);
    }
  }

  readExact(length: number): Promise<Buffer> {
    if (this.buffer.length >= length) {
      const slice = this.buffer.subarray(0, length);
      this.buffer = this.buffer.subarray(length);
      return Promise.resolve(slice);
    }
    if (this.closedError) {
      return Promise.reject(this.closedError);
    }
    return new Promise<Buffer>((resolve, reject) => {
      this.waiters.push({ needed: length, resolve, reject });
    });
  }

  abort(error: Error): void {
    this.failAll(error);
  }

  detach(): Buffer {
    this.socket.removeListener('readable', this.onReadable);
    this.socket.removeListener('error', this.onError);
    this.socket.removeListener('close', this.onClose);
    this.socket.removeListener('end', this.onClose);
    const remaining = this.buffer;
    this.buffer = Buffer.alloc(0);
    return remaining;
  }
}

function encodeSocks5TargetAddress(host: string): Buffer {
  const normalized = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (net.isIP(normalized) === 4) {
    const octets = normalized.split('.').map((part) => Number.parseInt(part, 10));
    return Buffer.from([0x01, ...octets]);
  }
  const hostBytes = Buffer.from(normalized, 'utf8');
  if (hostBytes.length > 255) {
    throw new Error('Target hostname exceeds SOCKS5 maximum length');
  }
  return Buffer.concat([Buffer.from([0x03, hostBytes.length]), hostBytes]);
}

async function performSocks5ConnectHandshake(
  socket: net.Socket,
  proxy: ResolvedProxy,
  targetHost: string,
  targetPort: number,
  timeoutMs: number
): Promise<net.Socket> {
  const reader = new SocketByteReader(socket);
  const timer = setTimeout(() => {
    reader.abort(new Error('Connection timed out'));
    socket.destroy();
  }, timeoutMs);

  try {
    const hasAuth = Boolean(proxy.username || proxy.password);
    socket.write(hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]));

    const methodReply = await reader.readExact(2);
    if (methodReply[0] !== 0x05) {
      throw new Error(`Invalid SOCKS5 version: ${methodReply[0]}`);
    }

    if (methodReply[1] === 0x02) {
      const userBytes = Buffer.from(proxy.username ?? '', 'utf8');
      const passBytes = Buffer.from(proxy.password ?? '', 'utf8');
      socket.write(
        Buffer.concat([
          Buffer.from([0x01, userBytes.length]),
          userBytes,
          Buffer.from([passBytes.length]),
          passBytes,
        ])
      );
      const authReply = await reader.readExact(2);
      if (authReply[1] !== 0x00) {
        throw new Error('SOCKS5 proxy authentication failed');
      }
    } else if (methodReply[1] !== 0x00) {
      throw new Error(`SOCKS5 proxy rejected authentication methods (code ${methodReply[1]})`);
    }

    const addressPart = encodeSocks5TargetAddress(targetHost);
    const portPart = Buffer.alloc(2);
    portPart.writeUInt16BE(targetPort, 0);
    socket.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addressPart, portPart]));

    const connectHeader = await reader.readExact(4);
    if (connectHeader[0] !== 0x05) {
      throw new Error(`Invalid SOCKS5 reply version: ${connectHeader[0]}`);
    }
    if (connectHeader[1] !== 0x00) {
      const reason = SOCKS5_REPLY_ERRORS[connectHeader[1]] ?? `error code ${connectHeader[1]}`;
      throw new Error(`SOCKS5 CONNECT failed: ${reason}`);
    }

    const atyp = connectHeader[3];
    if (atyp === 0x01) {
      await reader.readExact(4 + 2);
    } else if (atyp === 0x04) {
      await reader.readExact(16 + 2);
    } else if (atyp === 0x03) {
      const lenBuf = await reader.readExact(1);
      await reader.readExact(lenBuf[0] + 2);
    } else {
      throw new Error(`Unsupported SOCKS5 reply address type: ${atyp}`);
    }

    const leftover = reader.detach();
    if (leftover.length > 0) {
      socket.unshift(leftover);
    }
    return socket;
  } catch (error) {
    reader.detach();
    socket.destroy();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Connect to the proxy endpoint without issuing a CONNECT tunnel.
 * Used for plain HTTP targets behind an HTTP/HTTPS proxy, which often reject
 * CONNECT requests on port 80 and expect plain forwarded HTTP requests instead.
 */
export async function probeProxyReachability(
  proxy: ResolvedProxy,
  timeoutMs: number
): Promise<void> {
  const socket = await connectToProxySocket(proxy, timeoutMs);
  socket.destroy();
}

/**
 * Open a raw TCP tunnel through an HTTP, HTTPS, or SOCKS5 proxy to `targetHost:targetPort`.
 * The caller owns the returned socket and is responsible for destroying it.
 */
export async function openProxyTunnel(
  proxy: ResolvedProxy,
  targetHost: string,
  targetPort: number,
  timeoutMs: number
): Promise<net.Socket> {
  const deadline = Date.now() + timeoutMs;
  const socket = await connectToProxySocket(proxy, timeoutMs);
  const remainingMs = Math.max(1, deadline - Date.now());

  if (proxy.protocol === 'socks5:') {
    return performSocks5ConnectHandshake(socket, proxy, targetHost, targetPort, remainingMs);
  }
  return performHttpConnectHandshake(socket, proxy, targetHost, targetPort, remainingMs);
}
