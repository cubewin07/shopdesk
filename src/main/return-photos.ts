import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

export const PHOTO_KINDS = ['jpg', 'jpeg', 'png', 'heic', 'webp', 'mp4', 'mov'];
const isPhoto = (name: string) => PHOTO_KINDS.includes(path.extname(name).slice(1).toLowerCase());
const MAX_BYTES = 300 * 1024 * 1024;

/** Photos and videos of goods that came back, kept for a claim: copies in a folder per order, on this Mac only. */
export class ReturnPhotos {
  constructor(private readonly root: string) {}

  folder(shopId: string, platformOrderId: string): string {
    // Order numbers come from the platform: nothing but a plain name may become a folder.
    for (const part of [shopId, platformOrderId]) if (!/^[\w-]{1,100}$/.test(part)) throw new Error('no folder for this order');
    return path.join(this.root, shopId, platformOrderId);
  }

  async count(shopId: string, platformOrderId: string): Promise<number> {
    const names = await readdir(this.folder(shopId, platformOrderId)).catch(() => [] as string[]);
    return names.filter(isPhoto).length;
  }

  async add(shopId: string, platformOrderId: string, files: readonly string[]): Promise<number> {
    const folder = this.folder(shopId, platformOrderId);
    for (const file of files) {
      const known = await stat(file);
      if (!known.isFile() || known.size > MAX_BYTES || !isPhoto(file)) throw new Error('not a photo or video');
    }
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const file of files) await copyFile(file, path.join(folder, `${randomUUID().slice(0, 8)}-${path.basename(file)}`), constants.COPYFILE_EXCL);
    return this.count(shopId, platformOrderId);
  }
}
