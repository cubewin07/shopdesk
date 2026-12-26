import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
import { chmod, copyFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';

/** `/Applications/ShopDesk.app` from the path of the program running inside it. */
export const bundlePath = (execPath: string): string => path.resolve(execPath, '../../..');

/**
 * Starts scripts/swap-app.sh on its own: it waits until this process is gone, swaps the app and opens
 * it. It runs from a copy, because the installed one is replaced while it runs. Resolves once started.
 */
export async function startSwap(o: { script: string; newApp: string; installed: string; pid: number; tmpDir: string; logFile: string }): Promise<void> {
  const script = path.join(await mkdtemp(path.join(o.tmpDir, 'shopdesk-update-')), 'swap-app.sh');
  await copyFile(o.script, script);
  await chmod(script, 0o700);
  const log = openSync(o.logFile, 'a');
  try {
    const child = spawn('/bin/zsh', [script, o.newApp, o.installed, String(o.pid)], { detached: true, stdio: ['ignore', log, log] });
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
  } finally {
    closeSync(log);
  }
}
