import { CHANNELS } from '../shared/ipc';
import type { DailyBackup } from './backup/daily-backup';
import type { IpcMainLike } from './ipc';

/** Cài đặt → Sao lưu. The page never sends a path: the owner picks the folder in the system's dialog. */
export function registerBackupIpc(ipc: IpcMainLike, d: { backup: DailyBackup; chooseFolder: () => Promise<string | null>; showItemInFolder: (file: string) => void }): void {
  ipc.handle(CHANNELS.backupState, () => d.backup.state());
  ipc.handle(CHANNELS.backupNow, () => d.backup.run());
  ipc.handle(CHANNELS.backupChoose, async () => {
    const folder = await d.chooseFolder();
    return folder ? d.backup.choose(folder) : d.backup.state();
  });
  ipc.handle(CHANNELS.backupShow, () => {
    const last = d.backup.state().last;
    if (last) d.showItemInFolder(last.file);
  });
}
