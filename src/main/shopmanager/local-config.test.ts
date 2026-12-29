import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadShopManagerConfig, SHOPMANAGER_CONFIG_FILE } from './local-config';

const dir = () => mkdtempSync(path.join(tmpdir(), 'sm-cfg-'));

describe('loadShopManagerConfig', () => {
  test('no file: enabled, not read-only, dry run, local MCP address, 90 s poll', () => {
    expect(loadShopManagerConfig(dir())).toEqual({ config: { enabled: true, read: false, url: 'http://127.0.0.1:23090/mcp', dryRun: true, pollMs: 90_000 }, error: null });
  });

  test('reads the owner’s file', () => {
    const d = dir();
    writeFileSync(path.join(d, SHOPMANAGER_CONFIG_FILE), JSON.stringify({ dryRun: false, allowShops: ['sm-1'] }));
    expect(loadShopManagerConfig(d).config).toMatchObject({ dryRun: false, allowShops: ['sm-1'] });
  });

  test('a non-local url is refused and falls back to dry run', () => {
    const d = dir();
    writeFileSync(path.join(d, SHOPMANAGER_CONFIG_FILE), JSON.stringify({ url: 'http://192.168.1.5:23090/mcp', dryRun: false }));
    const r = loadShopManagerConfig(d);
    expect(r.config).toMatchObject({ url: 'http://127.0.0.1:23090/mcp', dryRun: true });
    expect(r.error).toMatch(/shopmanager\.local\.json/);
  });

  test('a broken file falls back to dry run and says why', () => {
    const d = dir();
    writeFileSync(path.join(d, SHOPMANAGER_CONFIG_FILE), '{ "dryRun": fals');
    const r = loadShopManagerConfig(d);
    expect(r.config.dryRun).toBe(true);
    expect(r.error).toMatch(/shopmanager\.local\.json/);
  });
});
