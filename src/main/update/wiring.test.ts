import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { EventBus, type AppEvent } from '../../core/events';
import { Settings } from '../../core/settings';
import { openDb } from '../../core/store/db';
import type { UpdateState } from '../../core/update/update-flow';
import { CHANNELS } from '../../shared/ipc';
import { FAKE_NEXT, wireUpdate, type UpdateWiringDeps } from './wiring';

function setup(over: Partial<UpdateWiringDeps> = {}) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const bus = new EventBus();
  const events: AppEvent[] = [];
  bus.onAny((e) => events.push(e));
  const db = over.db ?? openDb(':memory:');
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'shopdesk-update-'));
  const calls: string[] = [];
  wireUpdate({
    ipc: { handle: (c, fn) => void handlers.set(c, fn), on: () => {} },
    bus,
    db,
    settings: new Settings(db, bus),
    userDataDir,
    build: { commit: 'a'.repeat(40), date: null },
    packaged: true,
    inApplications: () => true,
    resourcesDir: '/nowhere',
    execPath: '/Applications/ShopDesk.app/Contents/MacOS/ShopDesk',
    holdWork: async () => void calls.push('hold'),
    resumeWork: () => void calls.push('resume'),
    quit: () => void calls.push('quit'),
    log: vi.fn(),
    ...over,
  });
  const invoke = async <T>(channel: string) => (await handlers.get(channel)!({})) as T;
  return { invoke, events, calls, db, userDataDir, state: () => invoke<UpdateState>(CHANNELS.updateState) };
}

test('pnpm start and a copy outside Applications cannot update themselves', async () => {
  expect((await setup({ packaged: false }).state()).unsupported).toBe('dev');
  expect((await setup({ inApplications: () => false }).state()).unsupported).toBe('not_in_applications');
  expect((await setup().state()).unsupported).toBeNull();
});

test('click, copy the database, quit; the next start reports the new version', async () => {
  const s = setup({ fake: 'a'.repeat(40) });
  await s.invoke(CHANNELS.updateCheck);
  await s.invoke(CHANNELS.updateStart);
  expect(s.calls).toEqual(['hold', 'quit']);
  expect(readdirSync(path.join(s.userDataDir, 'backups'))).toHaveLength(1);
  expect(s.events.some((e) => e.type === 'update.changed' && e.state.phase.kind === 'updating' && e.state.phase.step === 'restart')).toBe(true);

  const next = setup({ fake: FAKE_NEXT, db: s.db });
  expect(await next.invoke(CHANNELS.updateTakeNotice)).toBe('updated');
  expect(await next.invoke(CHANNELS.updateTakeNotice)).toBeNull();
});
