import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { MemorySecretStore, secretKeys } from '../../core/secrets';
import { importTokenFromClaudeConfig, readShopManagerToken } from './token';

const home = (json?: string) => {
  const d = mkdtempSync(path.join(tmpdir(), 'sm-home-'));
  if (json !== undefined) writeFileSync(path.join(d, '.claude.json'), json);
  return d;
};
const cfg = (auth: string) => JSON.stringify({ mcpServers: { shopmanager: { type: 'http', url: 'http://127.0.0.1:23090/mcp', headers: { Authorization: auth } } } });

describe('importTokenFromClaudeConfig', () => {
  test('imports a Bearer token once', () => {
    const s = new MemorySecretStore();
    expect(importTokenFromClaudeConfig(home(cfg('Bearer abc123')), s)).toBe(true);
    expect(s.get(secretKeys.shopManagerToken)).toBe('abc123');
  });

  test('no-op when a token is already set', () => {
    const s = new MemorySecretStore();
    s.set(secretKeys.shopManagerToken, 'keep');
    expect(importTokenFromClaudeConfig(home(cfg('Bearer other')), s)).toBe(false);
    expect(s.get(secretKeys.shopManagerToken)).toBe('keep');
  });

  test('no-op when the file is missing or has no shopmanager server', () => {
    const s = new MemorySecretStore();
    expect(importTokenFromClaudeConfig(home(), s)).toBe(false);
    expect(importTokenFromClaudeConfig(home('{"mcpServers":{}}'), s)).toBe(false);
    expect(s.get(secretKeys.shopManagerToken)).toBeNull();
  });

  test('never throws on bad JSON', () => {
    expect(importTokenFromClaudeConfig(home('{oops'), new MemorySecretStore())).toBe(false);
  });
});

describe('readShopManagerToken', () => {
  test('reads the Bearer token without storing it, null when absent', () => {
    expect(readShopManagerToken(home(cfg('Bearer abc123')))).toBe('abc123');
    expect(readShopManagerToken(mkdtempSync(path.join(tmpdir(), 'sm-none-')))).toBeNull();
  });
});
