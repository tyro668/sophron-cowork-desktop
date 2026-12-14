/** A reload supersedes every page; a page supersedes only its own group. */
export class GroupPageRequests {
  private readonly latest = new Map<string, symbol>();

  invalidate() {
    this.latest.clear();
  }

  begin(key: string | undefined) {
    if (key === undefined) this.invalidate();
    const scope = key ?? 'list';
    const request = Symbol();
    this.latest.set(scope, request);
    return () => this.latest.get(scope) === request;
  }
}

export function pageKey(id: string | null | undefined) {
  return id === undefined ? undefined : id === null ? 'ungrouped' : `g:${id}`;
}
