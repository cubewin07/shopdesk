import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { runBuild } from './build';

function script(body: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-build-'));
  const file = path.join(dir, 'app-build.sh');
  writeFileSync(file, `#!/bin/zsh\n${body}\n`);
  chmodSync(file, 0o755);
  return { file, log: path.join(dir, 'update.log') };
}
const sha = 'c'.repeat(40);

test('reports each step and returns the built app; the output is logged', async () => {
  const s = script(`print "STEP fetch"\nprint "noise"\nprint "STEP package"\nprint "READY ${sha} /a b/ShopDesk.app"`);
  const steps: string[] = [];
  expect(await runBuild(s.file, s.log, sha, (x) => steps.push(x)).done).toEqual({ commit: sha, appPath: '/a b/ShopDesk.app' });
  expect(steps).toEqual(['fetch', 'package']);
  expect(readFileSync(s.log, 'utf8')).toContain('noise');
});

test('asks for exactly the commit it was given', async () => {
  const s = script('print "READY $1 /a/ShopDesk.app"');
  expect((await runBuild(s.file, s.log, sha, () => {}).done).commit).toBe(sha);
});

test('a failure names its cause', async () => {
  const run = (body: string) => {
    const s = script(body);
    return runBuild(s.file, s.log, sha, () => {}).done;
  };
  await expect(run('print -u2 "missing tool: pnpm"; exit 3')).rejects.toMatchObject({ why: 'missing_tool', message: expect.stringContaining('missing tool: pnpm') });
  await expect(run('exit 4')).rejects.toMatchObject({ why: 'already_building' });
  await expect(run('exit 1')).rejects.toMatchObject({ why: 'build' });
  await expect(run('exit 0')).rejects.toMatchObject({ why: 'build' }); // never said READY
}, 30_000); // four login shells, on a busy Mac

test('stop ends the build', async () => {
  const s = script('print "STEP fetch"\nsleep 30');
  let started: () => void = () => {};
  const fetching = new Promise<void>((r) => (started = r));
  const run = runBuild(s.file, s.log, sha, () => started());
  await fetching;
  run.stop();
  await expect(run.done).rejects.toMatchObject({ why: 'build' });
});
