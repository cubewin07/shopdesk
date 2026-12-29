import { randomUUID } from 'node:crypto';
import type { AuditLog } from '../audit';
import type { Platform } from '../domain';
import type { EventBus } from '../events';
import { readSheets } from '../sheet/read';
import { SheetError, type Sheet } from '../sheet/types';
import type { Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { findHeader, matchColumns, otherPlatform, rememberKeys, type Header } from './columns';
import { missingFields } from './fields';
import { importBank } from './import-bank';
import { importCosts } from './import-costs';
import { importOrders } from './import-orders';
import { importPayouts } from './import-payouts';
import { importProducts } from './import-products';
import type { ImportJob, Outcome } from './outcome';
import { Table } from './table';
import { IMPORT_KINDS, needsShop, SKIPPED_SHOWN, type ColumnMatch, type ImportKind, type ImportOptions, type ImportPreview, type ImportRecord, type OpenedFile } from './types';
import { textOf } from './values';

const IMPORTERS: Record<ImportKind, (job: ImportJob) => Outcome> = { orders: importOrders, payouts: importPayouts, products: importProducts, ads: importCosts, costs: importCosts, bank: importBank };

/** Files kept open at once. The page has one; a second one covers a slow click. */
const MAX_OPEN = 2;

interface Open {
  name: string;
  fileAt: string;
  sheets: Sheet[];
}

export interface ImporterDeps {
  db: Database;
  bus: EventBus;
  audit: AuditLog;
  now?: () => number;
}

/** Undoes a preview. */
class Undo extends Error {}

/** Brings files into the store. A preview is the same import, undone: what it says is what will happen. */
export class Importer {
  private readonly open_ = new Map<string, Open>();
  private readonly shops: ShopsRepo;
  private readonly now: () => number;

  constructor(private readonly d: ImporterDeps) {
    this.shops = new ShopsRepo(d.db);
    this.now = d.now ?? Date.now;
  }

  /** Reads the file and keeps it in memory; nothing is written. `modifiedAt`: when the file was made. */
  open(data: Uint8Array, name: string, modifiedAt: number): OpenedFile {
    try {
      const sheets = readSheets(data).filter((s) => s.rows.length > 0);
      if (sheets.length === 0) return { ok: false, name, problem: 'empty' };
      for (const id of [...this.open_.keys()].slice(0, Math.max(0, this.open_.size - MAX_OPEN + 1))) this.open_.delete(id);
      const id = randomUUID();
      this.open_.set(id, { name, fileAt: new Date(Math.min(modifiedAt, this.now())).toISOString(), sheets });
      return { ok: true, id, name, guess: guessKind(sheets) };
    } catch (e) {
      if (e instanceof SheetError) return { ok: false, name, problem: e.problem };
      throw e;
    }
  }

  close(id: string): void {
    this.open_.delete(id);
  }

  preview(id: string, o: ImportOptions): ImportPreview {
    let out: ImportPreview | undefined;
    try {
      this.d.db.transaction(() => {
        out = this.work(this.file(id), o, randomUUID()).preview;
        throw new Undo();
      })();
    } catch (e) {
      if (!(e instanceof Undo)) throw e;
    }
    return out!;
  }

  /** Everything or nothing: one transaction. */
  run(id: string, o: ImportOptions): ImportPreview {
    const file = this.file(id);
    const importId = randomUUID();
    const done = this.d.db.transaction(() => {
      const { preview, columns, platform, headers } = this.work(file, o, importId);
      if (preview.missing.length > 0 || preview.directionUnknown) throw new Error('import_not_ready');
      this.remember(o.kind, platform, columns, headers);
      const { added, known, skipped } = preview.counts;
      this.d.audit.record({ actor: 'operator', action: 'import.done', shopId: o.shopId, details: { import: { kind: o.kind, file: file.name, added, known, skipped } } });
      return preview;
    })();
    if (o.kind === 'orders') this.d.bus.emit({ type: 'orders.synced', shopId: o.shopId! });
    this.d.bus.emit({ type: 'import.done', kind: o.kind });
    return done;
  }

  history(limit = 100): ImportRecord[] {
    return this.d.db
      .prepare(
        `SELECT id, kind, shop_id AS shopId, file_name AS fileName, rows_added AS added, rows_known AS known, rows_skipped AS skipped,
                covers_from AS coversFrom, covers_to AS coversTo, created_at AS createdAt FROM imports ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(limit) as ImportRecord[];
  }

  private file(id: string): Open {
    const f = this.open_.get(id);
    if (!f) throw new Error('import_file_gone');
    return f;
  }

  private work(file: Open, o: ImportOptions, importId: string): { preview: ImportPreview; columns: ColumnMatch[]; platform: Platform | null; headers: string[] } {
    const shop = o.shopId ? this.shops.get(o.shopId) : null;
    if (o.shopId ? !shop : needsShop(o.kind)) throw new Error('import_needs_shop');
    const platform = shop?.platform ?? null;
    const sheet = o.sheet !== undefined && file.sheets[o.sheet] ? o.sheet : likeliest(o.kind, file.sheets, platform);
    const { rows } = file.sheets[sheet]!;
    const header = findHeader(o.kind, file.sheets[sheet]!, platform)!;
    const body = rows.slice(header.at + 1);
    const columns = matchColumns(o.kind, header.headers, platform, this.remembered(o.kind, platform), o.columns)
      .map((c): ColumnMatch => ({ ...c, sample: sampleOf(body, c.index) }))
      .filter((c) => c.header !== '' || c.sample !== '');

    const base: ImportPreview = {
      sheets: file.sheets.map((s) => s.name),
      sheet,
      headerLine: rows[header.at]!.line,
      columns,
      missing: missingFields(o.kind, new Set(columns.flatMap((c) => c.field ?? [])), o),
      directionUnknown: false,
      counts: { added: 0, known: 0, updated: 0, skipped: 0 },
      skipped: [],
      notes: [],
      samples: [],
      days: null,
      complete: false,
      covers: [],
      holds: null,
      costPrices: 0,
      payouts: 0,
    };
    const other = otherPlatform(o.kind, header.headers, platform);
    if (other) base.notes.push({ code: 'other_platform', platform: other });
    if (base.missing.length > 0) return { preview: base, columns, platform, headers: header.headers };

    const at = new Date(this.now()).toISOString();
    this.d.db
      .prepare('INSERT INTO imports (id, kind, shop_id, file_name, rows_added, rows_known, rows_skipped, created_at, file_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?)')
      .run(importId, o.kind, o.shopId ?? null, file.name, at, file.fileAt);
    const table = new Table(body, columns);
    const r = IMPORTERS[o.kind]({ db: this.d.db, table, options: o, shop, fileAt: file.fileAt, now: this.now(), importId });
    const skipped = r.skips.lines;
    this.d.db
      .prepare('UPDATE imports SET rows_added = ?, rows_known = ?, rows_skipped = ?, covers_from = ?, covers_to = ? WHERE id = ?')
      .run(r.added, r.known, skipped.length, r.coversFrom ?? null, r.coversTo ?? null, importId);
    const holds = o.kind === 'orders' ? this.d.db.prepare('SELECT complete_from AS "from", synced_at AS "to" FROM order_sync WHERE shop_id = ?').get(o.shopId) : null;
    const preview: ImportPreview = {
      ...base,
      directionUnknown: r.directionUnknown ?? false,
      counts: { added: r.added, known: r.known, updated: r.updated, skipped: skipped.length },
      skipped: skipped.slice(0, SKIPPED_SHOWN),
      notes: [...base.notes, ...(table.unsure ? [{ code: 'dates_unsure' as const, ...table.unsure }] : []), ...r.notes],
      samples: r.samples,
      days: r.days ?? null,
      complete: r.complete ?? false,
      covers: r.covers ?? [],
      holds: (holds as ImportPreview['holds'] | undefined) ?? null,
      costPrices: r.costPrices ?? 0,
      payouts: r.payouts ?? 0,
    };
    return { preview, columns, platform, headers: header.headers };
  }

  private remembered(kind: ImportKind, platform: Platform | null): Map<string, string | null> {
    const rows = this.d.db.prepare('SELECT header, field FROM import_columns WHERE kind = ? AND platform = ?').all(kind, platform ?? '') as { header: string; field: string | null }[];
    return new Map(rows.map((r) => [r.header, r.field]));
  }

  /** Only what the owner decided: a name ShopDesk knows by itself may get better in a later version. */
  private remember(kind: ImportKind, platform: Platform | null, columns: readonly ColumnMatch[], headers: readonly string[]): void {
    const keys = rememberKeys(headers);
    const save = this.d.db.prepare('INSERT INTO import_columns (kind, platform, header, field) VALUES (?, ?, ?, ?) ON CONFLICT (kind, platform, header) DO UPDATE SET field = excluded.field');
    for (const c of columns) if (c.by === 'owner' && keys[c.index]) save.run(kind, platform ?? '', keys[c.index], c.field);
  }
}

const sampleOf = (rows: Sheet['rows'], index: number): string => {
  const r = rows.slice(0, 50).find((x) => textOf(x.cells[index] ?? null) !== '');
  return r ? textOf(r.cells[index]!).replace(/\s+/g, ' ').slice(0, 60) : '';
};

const best = (kind: ImportKind, sheets: readonly Sheet[], platform: Platform | null): { sheet: number; header: Header }[] =>
  sheets
    .map((s, sheet) => ({ sheet, header: findHeader(kind, s, platform)! }))
    .toSorted((a, b) => Number(b.header.complete) - Number(a.header.complete) || b.header.score - a.header.score);

const likeliest = (kind: ImportKind, sheets: readonly Sheet[], platform: Platform | null): number => best(kind, sheets, platform)[0]!.sheet;

/** So many of its headers known, a file is of that kind even if a needed column goes by a new name. */
const CLEARLY = 4;

/** What the file seems to be: the kind its headers fit best. Null when none fits, or two fit as well. */
function guessKind(sheets: readonly Sheet[]): ImportKind | null {
  const [first, second] = IMPORT_KINDS.map((kind) => ({ kind, header: best(kind, sheets, null)[0]!.header }))
    .filter((f) => f.header.complete || f.header.score >= CLEARLY)
    .toSorted((a, b) => b.header.score - a.header.score);
  return first && first.header.score > (second?.header.score ?? 0) ? first.kind : null;
}
