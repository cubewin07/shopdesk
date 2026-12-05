import { describe, expect, test } from 'vitest';
import { SecretStoreUnavailableError } from '../core/secrets';
import { openDb } from '../core/store/db';
import { SafeStorageSecretStore } from './secrets-safe-storage';

const reversing = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s: string) => Buffer.from([...s].reverse().join(''), 'utf8'),
  decryptString: (b: Buffer) => [...b.toString('utf8')].reverse().join(''),
});

describe('SafeStorageSecretStore', () => {
  test('set then get round-trips, and the stored blob is not the plaintext', () => {
    const db = openDb(':memory:');
    const store = new SafeStorageSecretStore(db, reversing());
    store.set('proxy-password:s1', 'hunter2');
    expect(store.get('proxy-password:s1')).toBe('hunter2');
    const row = db.prepare('SELECT value FROM secrets').get() as { value: Buffer };
    expect(row.value.toString('utf8')).not.toBe('hunter2');
  });

  test('get returns null for a missing key', () => {
    expect(new SafeStorageSecretStore(openDb(':memory:'), reversing()).get('nope')).toBeNull();
  });

  test('refuses to store when encryption is unavailable, writing nothing', () => {
    const db = openDb(':memory:');
    const store = new SafeStorageSecretStore(db, reversing(false));
    expect(() => store.set('telegram-token', 't')).toThrow(SecretStoreUnavailableError);
    expect(db.prepare('SELECT COUNT(*) AS n FROM secrets').get()).toEqual({ n: 0 });
  });

  test('delete removes the entry', () => {
    const store = new SafeStorageSecretStore(openDb(':memory:'), reversing());
    store.set('mcp-token', 'x');
    store.delete('mcp-token');
    expect(store.get('mcp-token')).toBeNull();
  });
});
