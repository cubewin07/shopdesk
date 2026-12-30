import { access, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Settings } from '../../core/settings';
import { DAY_MS, vnDayStart } from '../../core/stats/vn-time';
import type { Database } from '../../core/store/db';
import type { BackupState } from '../../shared/backup';
import { copyDb } from '../update/backup';

const FOLDER = 'backup.folder';
const LAST = 'backup.last';
const KEEP = 14;
const LOOK_MS = 30 * 60_000;
const NAME = /^shopdesk-ngay-\d{4}-\d{2}-\d{2}\.sqlite$/;

export interface DailyBackupDeps {
  db: Database;
  settings: Settings;
  /** Where copies go until the owner picks a folder, and while that folder can't be reached (a drive unplugged). */
  fallbackDir: string;
  now?: () => number;
  log?: (msg: string, details?: object) => void;
}

/** A copy of everything ShopDesk knows, once a day (#38). From 2027 it holds the only record of stock and debts. */
export class DailyBackup {
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private failed = false;
  private running: Promise<BackupState> | null = null;

  constructor(private readonly d: DailyBackupDeps) {
    this.now = d.now ?? Date.now;
  }

  start(): void {
    const look = () => void this.ifDue().catch(() => {});
    look();
    this.timer = setInterval(look, LOOK_MS);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  state(): BackupState {
    const last = this.d.settings.get(LAST);
    return { folder: this.chosen(), last: last ? (JSON.parse(last) as BackupState['last']) : null, failed: this.failed };
  }

  /** The folder changes, and gets its first copy at once: that shows it works. */
  async choose(folder: string): Promise<BackupState> {
    this.d.settings.set(FOLDER, folder);
    return this.run();
  }

  async ifDue(): Promise<void> {
    const last = this.state().last;
    // A copy that had to go to the other folder is tried again: the drive may be back.
    if (!last || last.elsewhere || vnDayStart(Date.parse(last.at)) < vnDayStart(this.now())) await this.run();
  }

  run(): Promise<BackupState> {
    this.running ??= this.copy().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private chosen(): string | null {
    return this.d.settings.get(FOLDER) || null;
  }

  private async copy(): Promise<BackupState> {
    const at = this.now();
    const chosen = this.chosen();
    // Only a folder that is there: making it again would write onto this Mac where the drive's name used to be.
    const there = chosen !== null && (await access(chosen).then(() => true, () => false));
    const dirs = [...(there ? [chosen] : []), this.d.fallbackDir];
    for (const dir of dirs) {
      const file = path.join(dir, `shopdesk-ngay-${new Date(vnDayStart(at) + DAY_MS / 2).toISOString().slice(0, 10)}.sqlite`);
      try {
        await copyDb(this.d.db, file);
        const copies = (await readdir(dir)).filter((f) => NAME.test(f)).sort();
        for (const old of copies.slice(0, -KEEP)) await rm(path.join(dir, old), { force: true });
        this.d.settings.set(LAST, JSON.stringify({ at: new Date(at).toISOString(), file, elsewhere: chosen !== null && dir !== chosen }));
        this.failed = false;
        return this.state();
      } catch (e) {
        this.d.log?.('daily backup failed', { dir, error: String(e) });
      }
    }
    this.failed = true;
    return this.state();
  }
}
