import type { OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { CredentialStore } from '../utils/credential-store';

export interface McpOAuthRecord {
  clientInformation?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  redirectUri?: string;
  lastState?: string;
  discovery?: OAuthDiscoveryState;
  updatedAt: number;
}

export class McpOAuthStore extends CredentialStore<McpOAuthRecord> {
  get(serverId: string): McpOAuthRecord | undefined {
    return this.load()[serverId];
  }

  update(serverId: string, patch: Partial<Omit<McpOAuthRecord, 'updatedAt'>>): McpOAuthRecord {
    const data = this.load();
    const current = data[serverId] ?? { updatedAt: 0 };
    const next: McpOAuthRecord = { ...current, ...patch, updatedAt: this.now() };
    if (patch.tokens) {
      next.tokens = this.encryptTokens(patch.tokens);
    }
    if (patch.clientInformation) {
      next.clientInformation = this.encryptClient(patch.clientInformation);
    }
    if (patch.codeVerifier !== undefined) {
      next.codeVerifier = patch.codeVerifier ? this.encode(patch.codeVerifier) : undefined;
    }
    data[serverId] = next;
    this.persist();
    return this.read(serverId)!;
  }

  read(serverId: string): McpOAuthRecord | undefined {
    const stored = this.load()[serverId];
    if (!stored) return undefined;
    return {
      ...stored,
      tokens: stored.tokens ? this.decryptTokens(stored.tokens) : undefined,
      clientInformation: stored.clientInformation
        ? this.decryptClient(stored.clientInformation)
        : undefined,
      codeVerifier: stored.codeVerifier ? this.safeDecrypt(stored.codeVerifier) : undefined,
    };
  }

  delete(serverId: string): void {
    const data = this.load();
    if (!data[serverId]) return;
    delete data[serverId];
    this.persist();
  }

  /** Decryptable secret strings, for log redaction only. */
  allSecretValues(): string[] {
    const values: string[] = [];
    for (const serverId of Object.keys(this.load())) {
      const record = this.read(serverId);
      if (!record) continue;
      const tokens = record.tokens;
      if (tokens?.access_token) values.push(tokens.access_token);
      if (tokens?.refresh_token) values.push(tokens.refresh_token);
      if (tokens?.id_token) values.push(tokens.id_token);
      const client = record.clientInformation as { client_secret?: string } | undefined;
      if (client?.client_secret) values.push(client.client_secret);
      if (record.codeVerifier) values.push(record.codeVerifier);
    }
    return values;
  }

  private encryptTokens(tokens: OAuthTokens): OAuthTokens {
    return {
      ...tokens,
      access_token: this.encode(tokens.access_token),
      refresh_token: tokens.refresh_token ? this.encode(tokens.refresh_token) : undefined,
      id_token: tokens.id_token ? this.encode(tokens.id_token) : undefined,
    };
  }

  private decryptTokens(tokens: OAuthTokens): OAuthTokens {
    return {
      ...tokens,
      access_token: this.safeDecrypt(tokens.access_token) ?? '',
      refresh_token: tokens.refresh_token ? this.safeDecrypt(tokens.refresh_token) : undefined,
      id_token: tokens.id_token ? this.safeDecrypt(tokens.id_token) : undefined,
    };
  }

  private encryptClient(info: OAuthClientInformationMixed): OAuthClientInformationMixed {
    const secret = (info as { client_secret?: string }).client_secret;
    if (!secret) return info;
    return { ...info, client_secret: this.encode(secret) };
  }

  private decryptClient(info: OAuthClientInformationMixed): OAuthClientInformationMixed {
    const secret = (info as { client_secret?: string }).client_secret;
    if (!secret) return info;
    const decrypted = this.safeDecrypt(secret);
    return { ...info, client_secret: decrypted };
  }

  private safeDecrypt(value: string): string | undefined {
    try {
      return this.decode(value);
    } catch {
      return undefined;
    }
  }
}
