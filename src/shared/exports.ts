import type { CostsQuery } from '../core/finance/costs-report';
import type { OrderFilter } from '../core/orders/orders-store';
import type { ReconcileQuery } from '../core/reconcile/reconcile';
import type { ReviewFilter } from '../core/reviews/reviews-store';
import type { OverviewQuery } from '../core/stats/overview';

/** What to put in a file: the same question the page asked, so the file holds the same answer. A `limit` is ignored: a file has every row. */
export type ExportRequest =
  | { what: 'report'; format: 'xlsx' | 'pdf'; query: OverviewQuery }
  | { what: 'orders'; filter: OrderFilter }
  | { what: 'costs'; query: CostsQuery }
  | { what: 'reconcile'; query: ReconcileQuery }
  | { what: 'reviews'; filter: ReviewFilter };
export type ExportKind = ExportRequest['what'];

export interface ExportResult {
  /** The file's name, without its folder. */
  file: string;
  /** Rows of the list; null for a report. */
  rows: number | null;
}

/** In Nhật ký. Never what was searched for: that can be a buyer's name. */
export interface ExportNote extends ExportResult {
  what: ExportKind;
  format: 'xlsx' | 'pdf';
  /** "Tháng này, Shopee". */
  covers: string;
}
