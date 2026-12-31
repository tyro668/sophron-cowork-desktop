import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import electron from 'electron';

const OS_KEY_PREFIX = 'v1:os:';
const LOCAL_KEY = 'v1:local';
const KEY_LENGTH = 32;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

export function createSettingsKey(userData = electron.app.getPath('userData')): {
  key: Buffer;
  descriptor: string;
} {
  const { safeStorage } = electron;
  if (
    safeStorage?.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  ) {
    const key = randomBytes(KEY_LENGTH);
    const sealed = safeStorage.encryptString(key.toString('base64'));
    return { key, descriptor: OS_KEY_PREFIX + sealed.toString('base64') };
  }

  // Systems without a credential service keep a private key outside the database.
  // A failed import may already have created this file. Never replace an existing key.
  const path = join(userData, 'settings.key');
  if (!existsSync(path)) writeFileSync(path, randomBytes(KEY_LENGTH), { mode: 0o600, flag: 'wx' });
  return { key: loadSettingsKey(LOCAL_KEY, userData), descriptor: LOCAL_KEY };
}

export function loadSettingsKey(
  descriptor: string,
  userData = electron.app.getPath('userData')
): Buffer {
  try {
    let key: Buffer;
    if (descriptor.startsWith(OS_KEY_PREFIX)) {
      const sealed = Buffer.from(descriptor.slice(OS_KEY_PREFIX.length), 'base64');
      key = Buffer.from(electron.safeStorage.decryptString(sealed), 'base64');
    } else if (descriptor === LOCAL_KEY) {
      key = readFileSync(join(userData, 'settings.key'));
    } else {
      throw new Error('Unknown key format');
    }
    if (key.length === KEY_LENGTH) return key;
  } catch {
    // Never recover a missing key by creating a different one for the same database.
  }
  throw new Error('Unable to unlock settings');
}

function encrypt(key: Buffer, namespace: string, value: Buffer): Buffer {
  const nonce = randomBytes(NONCE_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(namespace));
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]);
}

function decrypt(key: Buffer, namespace: string, value: Buffer): Buffer {
  try {
    const dataOffset = NONCE_LENGTH + TAG_LENGTH;
    const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, NONCE_LENGTH), {
      authTagLength: TAG_LENGTH,
    });
    decipher.setAAD(Buffer.from(namespace));
    decipher.setAuthTag(value.subarray(NONCE_LENGTH, dataOffset));
    return Buffer.concat([decipher.update(value.subarray(dataOffset)), decipher.final()]);
  } catch {
    throw new Error(`Unable to read settings section: ${namespace}`);
  }
}

export function encryptSettings(key: Buffer, namespace: string, json: string): Buffer {
  return encrypt(key, namespace, Buffer.from(json));
}

export function decryptSettings(key: Buffer, namespace: string, value: Buffer): string {
  return decrypt(key, namespace, value).toString('utf8');
}

// Keep binary secrets in a separate authentication domain from app_settings.
export function createSecretCipher(key: Buffer) {
  return {
    encrypt: (name: string, value: Buffer) => encrypt(key, `secret:${name}`, value),
    decrypt: (name: string, value: Buffer) => decrypt(key, `secret:${name}`, value),
  };
}

export type SecretCipher = ReturnType<typeof createSecretCipher>;
