/** One reservation per version-store/table. Reserve at dispatch, before queueing
 * or START_SYNC. Never order retries by file times, server IDs or callback time. */
export class UploadFence {
  private readonly current = new Map<string, symbol>();

  begin(id: string) {
    const token = Symbol();
    this.current.set(id, token);
    const isCurrent = () => this.current.get(id) === token;
    return {
      isCurrent,
      release: () => {
        if (isCurrent()) this.current.delete(id);
      },
    };
  }

  invalidate(id: string): void {
    this.current.delete(id);
  }

  reset(): void {
    this.current.clear();
  }
}

/** Private to one upload. Never serialized into the remote status payload. */
export interface UploadReceipt {
  isCurrent(): boolean;
  confirm(): void;
}
