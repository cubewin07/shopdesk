import type { Shop } from '../domain';
import type { Database } from '../store/db';
import type { VnDate } from '../stats/period';
import { vnDate, vnDateStart } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import type { Skips, Table } from './table';
import type { ImportNote, ImportOptions, ImportSample, Span } from './types';

/** Everything one import works with. */
export interface ImportJob {
  db: Database;
  table: Table;
  options: ImportOptions;
  shop: Shop | null;
  /** When the file was made. Of two files about the same thing, the newer one is right. */
  fileAt: string;
  now: number;
  importId: string;
}

/** What an import did, or in a preview would do. */
export interface Outcome {
  added: number;
  known: number;
  updated: number;
  skips: Skips;
  notes: ImportNote[];
  samples: ImportSample[];
  directionUnknown?: true;
  days?: { from: VnDate; to: VnDate } | null;
  complete?: boolean;
  covers?: Span[];
  costPrices?: number;
  payouts?: number;
  /** What `imports` keeps: the days the file is about. */
  coversFrom?: string;
  coversTo?: string;
}

export const SAMPLES = 5;

/** The days from the first to the last of these moments. The last one ends no later than the file. */
export function daysCovered(moments: readonly string[], fileAt: string): { coversFrom?: string; coversTo?: string } {
  if (moments.length === 0) return {};
  const sorted = moments.toSorted();
  const last = vnDate(Date.parse(sorted.at(-1)!));
  return { coversFrom: vnDate(Date.parse(sorted[0]!)), coversTo: vnDateStart(last) + DAY_MS <= Date.parse(fileAt) ? last : fileAt };
}
