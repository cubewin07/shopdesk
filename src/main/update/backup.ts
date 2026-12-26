import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Database } from '../../core/store/db';

const KEEP = 3;

/** Copies the open database before an update, named by time and the version that wrote it. Returns the file. */
export async function backupDb(db: Database, dir: string, commit: string, now = new Date()): Promise<string> {
  // Buyer data: readable by this user only.
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '');
  const file = path.join(dir, `shopdesk-${stamp}-${commit.slice(0, 7)}.sqlite`);
  const partial = `${file}.partial`;
  try {
    await db.backup(partial);
    await rename(partial, file);
  } catch (e) {
    await rm(partial, { force: true });
    throw e;
  }
  const copies = (await readdir(dir)).filter((f) => /^shopdesk-.*\.sqlite$/.test(f)).sort();
  for (const old of copies.slice(0, -KEEP)) await rm(path.join(dir, old), { force: true });
  return file;
}
