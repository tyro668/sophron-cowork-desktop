import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import path from 'path';

export interface SecretCodec {
  encrypt(value: string): string;
  decrypt(value: string): string;
}

/** No file means no codec either. In particular, a session-only store must never
 * probe the keychain, decode an old file or write plaintext as a fallback. */
export abstract class CredentialStore<T> {
  private cache: Record<string, T> | null = null;
  private readonly disk?: { file: string; codec: SecretCodec };
  protected readonly now: () => number;

  constructor(...args: [] | [file: string, codec: SecretCodec, now?: () => number]) {
    if (args.length) this.disk = { file: args[0], codec: args[1] };
    this.now = args[2] ?? Date.now;
  }

  protected encode(value: string): string {
    return this.disk ? this.disk.codec.encrypt(value) : value;
  }

  protected decode(value: string): string {
    return this.disk ? this.disk.codec.decrypt(value) : value;
  }

  protected load(): Record<string, T> {
    if (this.cache) return this.cache;
    try {
      this.cache =
        this.disk && existsSync(this.disk.file)
          ? (JSON.parse(readFileSync(this.disk.file, 'utf8')) as Record<string, T>)
          : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  protected persist(): void {
    if (!this.disk) return;
    const { file } = this.disk;
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.load(), null, 2), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, file);
  }
}
