/** Script and normalizer secrets are injected into the runtime environment only. */
import { CredentialStore } from '../utils/credential-store';

export const SECRET_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;

export interface SecretInfo {
  name: string;
  updatedAt: number;
}

interface StoredSecret {
  value: string;
  updatedAt: number;
}

export function scriptSecretScope(packageId: string): string {
  return `script:${packageId}`;
}

export function normalizerSecretScope(artifactId: string): string {
  return `normalizer:${artifactId}`;
}

export class SecretStore extends CredentialStore<Record<string, StoredSecret>> {
  list(scope: string): SecretInfo[] {
    return Object.entries(this.load()[scope] ?? {})
      .map(([name, item]) => ({ name, updatedAt: item.updatedAt }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  set(scope: string, name: string, value: string): SecretInfo {
    if (!SECRET_NAME_PATTERN.test(name))
      throw new Error('密钥名称只能用大写字母、数字和下划线，且以字母开头');
    if (!value.trim()) throw new Error('密钥值不能为空');
    const data = this.load();
    data[scope] = {
      ...(data[scope] ?? {}),
      [name]: { value: this.encode(value.trim()), updatedAt: this.now() },
    };
    this.persist();
    return { name, updatedAt: data[scope][name].updatedAt };
  }

  delete(scope: string, name: string): void {
    const data = this.load();
    if (!data[scope]?.[name]) return;
    delete data[scope][name];
    if (Object.keys(data[scope]).length === 0) delete data[scope];
    this.persist();
  }

  deleteScope(scope: string): void {
    const data = this.load();
    if (!data[scope]) return;
    delete data[scope];
    this.persist();
  }

  /** NAME → value for injection as environment variables. */
  env(scope: string): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [name, item] of Object.entries(this.load()[scope] ?? {})) {
      try {
        env[name] = this.decode(item.value);
      } catch {
        // Undecryptable (keychain changed): the script reports the missing variable.
      }
    }
    return env;
  }

  /** Every stored value (redaction). */
  allValues(): string[] {
    return Object.keys(this.load()).flatMap((scope) => Object.values(this.env(scope)));
  }
}

let current: SecretStore | null = null;

export function setSecretStore(store: SecretStore | null): void {
  current = store;
}

export function getSecretStore(): SecretStore | null {
  return current;
}
