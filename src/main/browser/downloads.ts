import { randomUUID } from 'node:crypto';
import path from 'node:path';

/** A save path in `dir` that doesn't overwrite anything: name.ext, name (1).ext, name (2).ext … */
export function uniqueDownloadPath(dir: string, filename: string, exists: (p: string) => boolean): string {
  const base = filename.split(/[/\\]/).pop()!.replace(/^\.+/, '').trim() || 'download';
  const ext = path.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  let candidate = path.join(dir, base);
  for (let n = 1; exists(candidate); n++) candidate = path.join(dir, `${stem} (${n})${ext}`);
  return candidate;
}

/** Finished downloads by opaque id: the renderer only ever sees ids, never paths. */
export class DownloadRegistry {
  private readonly paths = new Map<string, string>();

  add(filePath: string): string {
    const id = randomUUID();
    this.paths.set(id, filePath);
    return id;
  }

  pathOf(id: string): string | null {
    return this.paths.get(id) ?? null;
  }
}
