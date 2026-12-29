import type { OrderStatus, Platform } from '../../connectors/types';
import type { CostKind } from '../finance/types';
import type { SheetProblem } from '../sheet/types';
import type { VnDate } from '../stats/period';

/** What a file holds (overview-money design §5). */
export const IMPORT_KINDS = ['orders', 'products', 'payouts', 'ads', 'costs', 'bank'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Kinds that always belong to one shop. Ads and other costs may be shared; a bank account belongs to none. */
export const needsShop = (k: ImportKind): boolean => k === 'orders' || k === 'products' || k === 'payouts';

export type SkipReason =
  | 'no_id'
  /** Excel turned a long code into 5,8E+17: its last digits are gone. */
  | 'rounded_id'
  | 'no_date'
  | 'bad_date'
  | 'future_date'
  | 'no_amount'
  | 'bad_amount'
  | 'bad_quantity'
  | 'amounts_differ'
  | 'foreign_currency'
  | 'negative'
  | 'no_name'
  | 'no_price_or_stock'
  /** The shop was read after the file was made, and doesn't sell it any more. */
  | 'not_sold_now'
  | 'total_row'
  | 'not_paid'
  | 'both_ways'
  | 'unknown_owner'
  /** Another line of the same order or product can't be read. */
  | 'other_line_bad';

export interface SkippedLine {
  line: number;
  reason: SkipReason;
  /** What the file says there. */
  value?: string;
}

/** Things the owner should know before importing. None of them stops the import. */
export type ImportNote =
  | { code: 'other_platform'; platform: Platform }
  | { code: 'unknown_status' | 'unknown_fee'; values: { text: string; count: number }[] }
  /** The file's sales are not what ShopDesk has as order totals, so they are left out: comparing the two would prove nothing. */
  | { code: 'gross_differs'; count: number }
  /** Settlements whose parts don't add up to what was paid: a deduction sits in a column nobody matched. */
  | { code: 'unexplained'; count: number }
  /** Every date works as day/month and as month/day; `text` was read as `day`. */
  | { code: 'dates_unsure'; text: string; day: VnDate }
  /** Every order has the same status, so the file was probably filtered. */
  | { code: 'one_status'; status: OrderStatus }
  /** Days that already have ad costs from elsewhere, which this file would count on top. */
  | { code: 'ads_overlap'; days: number }
  /** Costs of the same kind, day, owner and note that another file gave another amount: a correction, or a second report. */
  | { code: 'costs_differ'; count: number };

/** What the owner chose. Everything left out is worked out from the file. */
export interface ImportOptions {
  kind: ImportKind;
  shopId?: string;
  sheet?: number;
  /** The owner's own match, by column number; null: don't use that column. */
  columns?: Record<number, string | null>;
  /** Orders: the file holds every order, whatever its status, of the days below. */
  complete?: boolean;
  from?: VnDate;
  to?: VnDate;
  /** Payouts: the file holds every line of its payouts, so they can be added up. */
  wholePayouts?: boolean;
  /** Cost prices: from which day they hold, where the file doesn't say. */
  appliesFrom?: VnDate;
  /** Ads and costs: this is another report than the ones before, so what looks the same is added and not replaced. */
  addToKnown?: boolean;
  /** Ads and costs without a date column: the month (`YYYY-MM`) the file is about. */
  month?: string;
}

export interface ColumnMatch {
  index: number;
  header: string;
  /** The first value under it. */
  sample: string;
  field: string | null;
  /** Who matched it. Null: nobody, so the owner may want to look. */
  by: 'name' | 'remembered' | 'owner' | null;
}

export interface Span {
  from: string;
  to: string;
}

/** The first few things the file would bring in, for the owner to recognise. */
export interface ImportSample {
  at: string | null;
  title: string;
  detail: string;
  amount: number | null;
  status?: OrderStatus;
  cost?: CostKind;
}

export interface ImportCounts {
  added: number;
  /** Already there. */
  known: number;
  /** Of those, the ones this file has newer data for. */
  updated: number;
  skipped: number;
}

export interface ImportPreview {
  sheets: string[];
  sheet: number;
  headerLine: number;
  columns: ColumnMatch[];
  /** Each entry: at least one of these fields must be matched first. Not empty: nothing below is worked out. */
  missing: string[][];
  /** Bank and fee lines: nothing says which amounts came in and which went out. */
  directionUnknown: boolean;
  counts: ImportCounts;
  /** The first `SKIPPED_SHOWN` of them. */
  skipped: SkippedLine[];
  notes: ImportNote[];
  samples: ImportSample[];
  /** Orders: the days of the file, and what ShopDesk will hold every order of when `complete`. */
  days: { from: VnDate; to: VnDate } | null;
  complete: boolean;
  covers: Span[];
  /** Orders: the days of this shop ShopDesk will then hold every order of. */
  holds: Span | null;
  /** Cost prices that would be set, and payouts that would be added up. */
  costPrices: number;
  payouts: number;
}
export const SKIPPED_SHOWN = 200;

export interface ImportRecord {
  id: string;
  kind: ImportKind;
  shopId: string | null;
  fileName: string;
  added: number;
  known: number;
  skipped: number;
  coversFrom: string | null;
  coversTo: string | null;
  createdAt: string;
}

export type OpenedFile = { ok: true; id: string; name: string; /** What the file seems to be. */ guess: ImportKind | null } | { ok: false; name: string; problem: SheetProblem };
