import { tmpdir } from 'node:os';
import path from 'node:path';
import type { EventBus } from '../../core/events';
import type { Settings } from '../../core/settings';
import type { Database } from '../../core/store/db';
import { UpdateFlow, type BuildInfo, type UpdateFlowDeps } from '../../core/update/update-flow';
import { CHANNELS } from '../../shared/ipc';
import type { IpcMainLike } from '../ipc';
import { backupDb } from './backup';
import { runBuild } from './build';
import { newerOnMain } from './github';
import { bundlePath, startSwap } from './restart';

const EXPECTED = 'update.expected';
const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 3_600_000;

export interface UpdateWiringDeps {
  ipc: IpcMainLike;
  bus: EventBus;
  db: Database;
  settings: Settings;
  userDataDir: string;
  build: BuildInfo;
  packaged: boolean;
  /** Only asked when packaged (macOS). */
  inApplications: () => boolean;
  /** Contents/Resources of the running app: the two scripts are there. */
  resourcesDir: string;
  execPath: string;
  holdWork: () => Promise<void>;
  resumeWork: () => void;
  quit: () => void;
  log: (msg: string, details?: unknown) => void;
  /** Development only (SHOPDESK_FAKE_UPDATE): the commit to pretend to run, to see the whole flow. */
  fake?: string;
}

/** The commit the fake update "builds". */
export const FAKE_NEXT = 'b'.repeat(40);

/** Cài đặt → Cập nhật: the flow, its IPC and the regular check. */
export function wireUpdate(d: UpdateWiringDeps): { flow: UpdateFlow; start(): void; stop(): void } {
  const logFile = path.join(d.userDataDir, 'logs', 'update.log');
  const current = d.fake ? { commit: d.fake, date: null } : d.build;
  let build: ReturnType<typeof runBuild> | null = null;

  const real: Pick<UpdateFlowDeps, 'check' | 'build' | 'restart'> = {
    check: () => {
      if (!current.commit) throw new Error('this build does not know its commit');
      return newerOnMain(current.commit);
    },
    build: async (commit, onStep) => {
      build = runBuild(path.join(d.resourcesDir, 'app-build.sh'), logFile, commit, onStep);
      try {
        return await build.done;
      } finally {
        build = null;
      }
    },
    restart: async (newApp) => {
      await startSwap({ script: path.join(d.resourcesDir, 'swap-app.sh'), newApp, installed: bundlePath(d.execPath), pid: process.pid, tmpDir: tmpdir(), logFile });
      d.quit();
    },
  };
  const fake: typeof real = {
    check: async () => (d.fake === FAKE_NEXT ? null : { commit: FAKE_NEXT, changes: ['feat: bản thử'] }),
    build: async (commit, onStep) => {
      for (const step of ['fetch', 'install', 'package', 'check'] as const) {
        onStep(step);
        await new Promise((r) => setTimeout(r, 150));
      }
      return { commit, appPath: '/fake/ShopDesk.app' };
    },
    restart: async () => d.quit(),
  };

  const flow = new UpdateFlow({
    current,
    unsupported: d.fake ? null : !d.packaged ? 'dev' : d.inApplications() ? null : 'not_in_applications',
    ...(d.fake ? fake : real),
    holdWork: d.holdWork,
    resumeWork: d.resumeWork,
    backup: async () => void (await backupDb(d.db, path.join(d.userDataDir, 'backups'), current.commit ?? 'unknown')),
    expected: { get: () => d.settings.get(EXPECTED) || null, set: (c) => d.settings.set(EXPECTED, c ?? '') },
    onChange: (state) => d.bus.emit({ type: 'update.changed', state }),
    log: d.log,
  });
  d.ipc.handle(CHANNELS.updateState, () => flow.state());
  d.ipc.handle(CHANNELS.updateCheck, () => flow.check());
  d.ipc.handle(CHANNELS.updateStart, () => flow.start());
  d.ipc.handle(CHANNELS.updateTakeNotice, () => flow.takeNotice());

  const timers: ReturnType<typeof setTimeout>[] = [];
  return {
    flow,
    start: () => {
      timers.push(setTimeout(() => void flow.check(), d.fake ? 0 : FIRST_CHECK_MS), setInterval(() => void flow.check(), CHECK_EVERY_MS));
    },
    stop: () => {
      for (const t of timers) clearTimeout(t);
      build?.stop();
    },
  };
}
