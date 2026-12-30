import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { ReturnPhotos } from './return-photos';

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), 'photos-'))));
afterEach(() => rm(dir, { recursive: true, force: true }));

test('copies photos into the folder of the order, two of the same name included', async () => {
  const photos = new ReturnPhotos(path.join(dir, 'kept'));
  const file = path.join(dir, 'IMG.JPG');
  await writeFile(file, 'x');
  expect(await photos.count('s1', 'A')).toBe(0);
  expect(await photos.add('s1', 'A', [file])).toBe(1);
  expect(await photos.add('s1', 'A', [file])).toBe(2);
  expect(await readdir(photos.folder('s1', 'A'))).toHaveLength(2);
});

test('keeps nothing when one of them is something else, and never leaves its own folder', async () => {
  const photos = new ReturnPhotos(path.join(dir, 'kept'));
  const [photo, other] = [path.join(dir, 'a.png'), path.join(dir, 'b.sh')];
  await writeFile(photo, 'x');
  await writeFile(other, 'x');
  await expect(photos.add('s1', 'A', [photo, other])).rejects.toThrow('not a photo');
  expect(await photos.count('s1', 'A')).toBe(0);
  expect(() => photos.folder('s1', '../../x')).toThrow('no folder');
});
