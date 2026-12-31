/** Bound at build time. Core never imports either host, even in a worker. */
export interface CredentialStore {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend(): string;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

export interface Prompt {
  type: 'question' | 'warning' | 'info' | 'error';
  title: string;
  message: string;
  detail?: string;
  buttons: string[];
  defaultId?: number;
  cancelId?: number;
}

export interface CoreHost {
  readonly runtime: string;
  readonly autoInstallSandboxTools: boolean;
  readonly interactive: boolean;
  readonly nodeEnv?: NodeJS.ProcessEnv;
  readonly runtimePaths: readonly string[];
  readonly userData: string;
  readonly home: string;
  readonly resources: string | undefined;
  readonly packaged: boolean;
  readonly appRoot: string;
  readonly version: string;
  readonly locale: string;
  readonly credentials: CredentialStore;
  readonly systemProxy: ((url: string) => Promise<string>) | null;
  openExternal(url: string): Promise<void>;
  confirm(prompt: Prompt): Promise<{ response: number }>;
}
