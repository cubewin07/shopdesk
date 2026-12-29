import { writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { Shop } from '../core/domain';
import { costsReport } from '../core/finance/costs-report';
import type { Finance } from '../core/finance/finance';
import type { OrdersStore } from '../core/orders/orders-store';
import type { Reconcile } from '../core/reconcile/reconcile';
import type { ReviewsStore } from '../core/reviews/reviews-store';
import { writeXlsx, type OutSheet } from '../core/sheet/write-xlsx';
import { OverviewQuerySchema, type Overview } from '../core/stats/overview';
import { periodWindow, vnDate } from '../core/stats/period';
import type { ShopSyncStore } from '../core/stats/shop-sync-store';
import type { Database } from '../core/store/db';
import { vi } from '../renderer/i18n/vi';
import type { ExportKind, ExportNote, ExportRequest, ExportResult } from '../shared/exports';
import { CHANNELS } from '../shared/ipc';
import { fullDays, scopeText } from './export/cover';
import { costsFile, ordersFile, reconcileFile, reviewsFile, type ListFile } from './export/list-sheets';
import { reportHtml } from './export/report-html';
import { reportSheets } from './export/report-sheets';
import { CostsQuerySchema } from './finance-ipc';
import { ReviewFilterSchema, type IpcMainLike } from './ipc';
import { OrderFilterSchema } from './orders-ipc';
import { ReconcileQuerySchema } from './reconcile-ipc';

type Format = ExportNote['format'];

export interface ExportIpcDeps {
  db: Database;
  finance: Finance;
  overview: Overview;
  orders: OrdersStore;
  reviews: ReviewsStore;
  reconcile: Reconcile;
  sync: ShopSyncStore;
  audit: AuditLog;
  /** `ShopManager.list`, as the pages have it: `ShopsRepo.list` leaves out the counter store. */
  shops: () => Shop[];
  /** Asks the owner where to save, with the system's own dialog. Null: they closed it. */
  choosePath: (suggested: string, format: Format) => Promise<string | null>;
  printPdf: (page: string) => Promise<Uint8Array>;
  showItemInFolder: (path: string) => void;
  now?: () => Date;
}

const Request: z.ZodType<ExportRequest> = z.discriminatedUnion('what', [
  z.strictObject({ what: z.literal('report'), format: z.enum(['xlsx', 'pdf']), query: OverviewQuerySchema }),
  z.strictObject({ what: z.literal('orders'), filter: OrderFilterSchema }),
  z.strictObject({ what: z.literal('costs'), query: CostsQuerySchema }),
  z.strictObject({ what: z.literal('reconcile'), query: ReconcileQuerySchema }),
  z.strictObject({ what: z.literal('reviews'), filter: ReviewFilterSchema }),
]);

/** A file ready to be made: everything in it is already read, so it holds what the page showed when the owner asked. */
interface Ready {
  covers: string;
  rows: number | null;
  /** The days in the suggested name: `2026-12-01-den-2026-12-29`. */
  days: string;
  make: () => Promise<Uint8Array>;
}
const daysOf = (from: number, to: number): string => [...new Set([vnDate(from), vnDate(Math.max(from, to - 1))])].join('-den-');

/** Every export. The page only says what it shows: the rows are read here, and only the owner names the place, in the system's dialog. */
export function registerExportIpc(ipc: IpcMainLike, d: ExportIpcDeps): void {
  const now = d.now ?? (() => new Date());
  let last: string | null = null;

  function prepare(q: ExportRequest): Ready {
    const at = now();
    const shops = d.shops();
    const sheets = (s: OutSheet[]) => async () => writeXlsx(s);
    const list = (f: ListFile, days = vnDate(at.getTime())): Ready => ({ covers: f.covers, rows: f.rows, days, make: sheets(f.sheets) });
    switch (q.what) {
      case 'report': {
        const r = d.overview.report(q.query);
        const scope = { name: scopeText(shops, q.query), everything: !q.query.platform && !q.query.shopId };
        const make = q.format === 'xlsx' ? sheets(reportSheets(r, shops, scope)) : () => d.printPdf(reportHtml(r, shops, scope));
        return { covers: `${vi.overview.periods[r.period.kind]}, ${fullDays(r.from, r.to)}, ${scope.name}`, rows: null, days: daysOf(Date.parse(r.from), Date.parse(r.to)), make };
      }
      case 'orders':
        return list(ordersFile(d.orders.page({ ...q.filter, limit: -1 }), q.filter, shops, d.sync.orderReads(), at));
      case 'costs': {
        const r = costsReport(d.db, d.finance, q.query, at.getTime());
        return list(costsFile(r, q.query, shops, at), daysOf(Date.parse(r.from), Date.parse(r.to)));
      }
      case 'reconcile': {
        const w = periodWindow(q.query.period, at.getTime());
        const span = { from: new Date(w.from).toISOString(), to: new Date(w.to).toISOString() };
        return list(reconcileFile(d.reconcile.report(q.query, Infinity), q.query, shops, span, at), daysOf(w.from, w.to));
      }
      case 'reviews':
        return list(reviewsFile(d.reviews.list({ ...q.filter, limit: -1 }), q.filter, shops, d.reviews.summary().reads, at));
    }
  }

  ipc.handle(CHANNELS.exportsSave, async (_e, raw): Promise<ExportResult | null> => {
    const q = Request.parse(raw);
    const format: Format = q.what === 'report' ? q.format : 'xlsx';
    const { covers, rows, days, make } = prepare(q);
    const path = await d.choosePath(`${vi.exports.fileNames[q.what satisfies ExportKind]}-${days}.${format}`, format);
    if (path === null) return null;
    await writeFile(path, await make());
    last = path;
    const file = basename(path);
    d.audit.record({ actor: 'operator', action: 'export.saved', details: { export: { what: q.what, format, covers, file, rows } satisfies ExportNote } });
    return { file, rows };
  });
  ipc.handle(CHANNELS.exportsReveal, () => {
    if (last) d.showItemInFolder(last);
  });
}
