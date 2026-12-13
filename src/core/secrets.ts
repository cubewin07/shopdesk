export interface SecretStore {
  set(key: string, value: string): void;
  get(key: string): string | null;
  delete(key: string): void;
}

/** Thrown when the OS cannot encrypt secrets. We never fall back to plaintext. */
export class SecretStoreUnavailableError extends Error {
  constructor() {
    super('OS secret encryption is unavailable; refusing to store secrets in plaintext');
    this.name = 'SecretStoreUnavailableError';
  }
}

export const secretKeys = {
  proxyPassword: (shopId: string) => `proxy-password:${shopId}`,
  telegramToken: 'telegram-token',
  mcpToken: 'mcp-token',
  anthropicApiKey: 'anthropic-api-key',
  sapoBridgeToken: 'sapo-bridge-token',
  shopManagerToken: 'shopmanager-token',
} as const;

/** In-memory store for tests. */
export class MemorySecretStore implements SecretStore {
  private readonly map = new Map<string, string>();
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  delete(key: string): void {
    this.map.delete(key);
  }
}
