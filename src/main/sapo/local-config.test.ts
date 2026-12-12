import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadSapoConfig, SAPO_CONFIG_FILE } from './local-config';

const dir = () => mkdtempSync(path.join(tmpdir(), 'sapo-cfg-'));

describe('loadSapoConfig', () => {
  test('no file: enabled, dry run, default port', () => {
    expect(loadSapoConfig(dir())).toEqual({ config: { enabled: true, port: 47820, dryRun: true }, error: null });
  });

  test('reads the owner’s file', () => {
    const d = dir();
    writeFileSync(path.join(d, SAPO_CONFIG_FILE), JSON.stringify({ port: 47900, dryRun: false, allowPages: ['p1'] }));
    expect(loadSapoConfig(d).config).toEqual({ enabled: true, port: 47900, dryRun: false, allowPages: ['p1'] });
  });

  test('a broken file falls back to dry run and says why', () => {
    const d = dir();
    writeFileSync(path.join(d, SAPO_CONFIG_FILE), '{ "dryRun": fals');
    const r = loadSapoConfig(d);
    expect(r.config.dryRun).toBe(true);
    expect(r.error).toMatch(/sapo\.local\.json/);
  });
});
