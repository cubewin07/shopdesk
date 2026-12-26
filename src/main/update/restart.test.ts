import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { bundlePath, startSwap } from './restart';

test('finds the .app around the running program', () => {
  expect(bundlePath('/Applications/ShopDesk.app/Contents/MacOS/ShopDesk')).toBe('/Applications/ShopDesk.app');
});

test('runs a copy of the script with the new app, the installed app and the process to wait for', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-swap-'));
  const script = path.join(dir, 'swap-app.sh');
  const logFile = path.join(dir, 'update.log');
  writeFileSync(script, 'print -r -- "$0|$1|$2|$3"\n');
  await startSwap({ script, newApp: '/n/ShopDesk.app', installed: '/Applications/ShopDesk.app', pid: 42, tmpDir: dir, logFile });
  await vi.waitFor(() => expect(readFileSync(logFile, 'utf8')).toContain('|/n/ShopDesk.app|/Applications/ShopDesk.app|42'));
  expect(readFileSync(logFile, 'utf8').split('|')[0]).not.toBe(script);
});

test('a script that is missing rejects, so ShopDesk stays open', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-swap-'));
  await expect(startSwap({ script: path.join(dir, 'nope.sh'), newApp: '/n.app', installed: '/i.app', pid: 1, tmpDir: dir, logFile: path.join(dir, 'l') })).rejects.toThrow();
});
