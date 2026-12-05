import { SecretStoreUnavailableError, type SecretStore } from '../core/secrets';
import type { Database } from '../core/store/db';

/** Subset of Electron's safeStorage, injected so it can be tested. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class SafeStorageSecretStore implements SecretStore {
  constructor(
    private readonly db: Database,
    private readonly crypto: SafeStorageLike,
  ) {}

  set(key: string, value: string): void {
    if (!this.crypto.isEncryptionAvailable()) throw new SecretStoreUnavailableError();
    this.db
      .prepare('INSERT INTO secrets (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, this.crypto.encryptString(value));
  }

  get(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM secrets WHERE key = ?').get(key) as { value: Buffer } | undefined;
    if (!row) return null;
    if (!this.crypto.isEncryptionAvailable()) throw new SecretStoreUnavailableError();
    return this.crypto.decryptString(row.value);
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM secrets WHERE key = ?').run(key);
  }
}
