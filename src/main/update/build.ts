import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { BUILD_STEPS, UpdateError, type BuildStep } from '../../core/update/update-flow';

const isStep = (s: string): s is BuildStep => (BUILD_STEPS as readonly string[]).includes(s);
const READY = /^READY ([0-9a-f]{40}) (\/.+\.app)$/;
/** Exit codes of scripts/app-build.sh with a cause of their own. */
const CAUSES = { 3: 'missing_tool', 4: 'already_building' } as const;

/** Runs scripts/app-build.sh for one commit; everything it prints goes to `logFile`, replacing the last run's. */
export function runBuild(script: string, logFile: string, commit: string, onStep: (s: BuildStep) => void): { done: Promise<{ commit: string; appPath: string }>; stop(): void } {
  // A login shell, for the PATH that Terminal has. Its own process group, so stop() ends pnpm too.
  const child = spawn('/bin/zsh', ['-lc', 'exec "$0" "$1"', script, commit], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const log = createWriteStream(logFile);
  log.on('error', () => {}); // a full disk must not take ShopDesk down
  let ready: { commit: string; appPath: string } | null = null;
  let lastError = '';
  let closed = false;
  child.stderr.setEncoding('utf8').on('data', (s: string) => {
    log.write(s);
    lastError = s.trim().split('\n').at(-1) || lastError;
  });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    log.write(`${line}\n`);
    const step = /^STEP (\w+)$/.exec(line)?.[1];
    if (step && isStep(step)) onStep(step);
    const m = READY.exec(line);
    if (m) ready = { commit: m[1]!, appPath: m[2]! };
  });
  const done = new Promise<{ commit: string; appPath: string }>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      closed = true;
      const settle = () => {
        if (code === 0 && ready) return resolve(ready);
        reject(new UpdateError(CAUSES[code as keyof typeof CAUSES] ?? 'build', `app-build.sh ended with ${code}: ${lastError}`));
      };
      if (log.errored) return settle();
      log.once('close', settle);
      log.end();
    });
  });
  const signal = (name: NodeJS.Signals) => {
    if (child.pid === undefined || closed) return;
    try {
      process.kill(-child.pid, name);
    } catch {
      // already gone
    }
  };
  return {
    done,
    stop: () => {
      signal('SIGTERM');
      // A command the script was just starting can miss the first signal.
      setTimeout(() => signal('SIGKILL'), 500);
    },
  };
}
