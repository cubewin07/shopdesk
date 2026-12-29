import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import { z } from 'zod';
import type { Importer } from '../core/import/importer';
import { IMPORT_KINDS, type OpenedFile } from '../core/import/types';
import { SHEET_LIMITS } from '../core/sheet/types';
import { vnDateStart, vnDate } from '../core/stats/period';
import { CHANNELS } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface ImportIpcDeps {
  importer: Importer;
  /** Asks the owner for a file with the system's own dialog. Null: they closed it. */
  choosePath: () => Promise<string | null>;
}

const Id = z.string().min(1).max(200);
const Day = z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(vnDateStart(d)) && vnDate(vnDateStart(d)) === d, 'not a date');
const Options = z.strictObject({
  kind: z.enum(IMPORT_KINDS),
  shopId: Id.optional(),
  sheet: z.number().int().min(0).max(1000).optional(),
  columns: z.record(z.coerce.number().int().min(0).max(20_000), z.string().min(1).max(50).nullable()).optional(),
  complete: z.boolean().optional(),
  from: Day.optional(),
  to: Day.optional(),
  wholePayouts: z.boolean().optional(),
  addToKnown: z.boolean().optional(),
  appliesFrom: Day.optional(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
});
/** A dropped file comes as its bytes: the page never names a path for the main process to open. */
const Dropped = z.strictObject({ name: z.string().min(1).max(500), modifiedAt: z.number().min(0), bytes: z.instanceof(Uint8Array) });

/** Thu chi → Nhập file. The file is read here; the page only ever gets what the preview shows. */
export function registerImportIpc(ipc: IpcMainLike, d: ImportIpcDeps): void {
  ipc.handle(CHANNELS.importsChoose, async (): Promise<OpenedFile | null> => {
    const path = await d.choosePath();
    return path === null ? null : readChosen(d.importer, path);
  });
  ipc.handle(CHANNELS.importsOpen, (_e, file): OpenedFile => {
    const f = Dropped.parse(file);
    const name = basename(f.name);
    return f.bytes.byteLength > SHEET_LIMITS.fileBytes ? { ok: false, name, problem: 'too_big' } : d.importer.open(f.bytes, name, f.modifiedAt);
  });
  ipc.handle(CHANNELS.importsPreview, (_e, id, options) => d.importer.preview(Id.parse(id), Options.parse(options)));
  ipc.handle(CHANNELS.importsRun, (_e, id, options) => d.importer.run(Id.parse(id), Options.parse(options)));
  ipc.handle(CHANNELS.importsClose, (_e, id) => d.importer.close(Id.parse(id)));
  ipc.handle(CHANNELS.importsHistory, () => d.importer.history());
}

async function readChosen(importer: Importer, path: string): Promise<OpenedFile> {
  const name = basename(path);
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) return { ok: false, name, problem: 'not_a_sheet' };
    if (stat.size > SHEET_LIMITS.fileBytes) return { ok: false, name, problem: 'too_big' };
    return importer.open(await file.readFile(), name, stat.mtimeMs);
  } finally {
    await file.close();
  }
}
