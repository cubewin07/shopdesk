/** A day and time as the sheet shows it. Sheets have no time zone: the reader of the column decides. */
export interface SheetTime {
  /** `YYYY-MM-DDTHH:mm:ss` */
  wall: string;
}

/** Null: an empty cell. A number too long for a computer's number (an order code) stays text, digit for digit. */
export type Cell = string | number | boolean | SheetTime | null;

export interface SheetRow {
  /** The row's number in the file, as the owner sees it. */
  line: number;
  cells: Cell[];
}

export interface Sheet {
  name: string;
  /** Rows with nothing in them are left out. */
  rows: SheetRow[];
}

export const SHEET_LIMITS = { fileBytes: 30 * 1024 * 1024, unpackedBytes: 300 * 1024 * 1024, rows: 200_000, columns: 1000, cells: 20_000_000 };
export type SheetLimits = typeof SHEET_LIMITS;

export type SheetProblem =
  | 'too_big'
  | 'too_many_rows'
  | 'broken'
  | 'password'
  /** Excel 97-2003 (.xls). */
  | 'old_format'
  | 'not_a_sheet'
  /** A text file in an old Vietnamese encoding: reading it would garble every accent. */
  | 'encoding'
  | 'empty';

/** Why a file can't be read. `detail` is for the log. */
export class SheetError extends Error {
  constructor(
    readonly problem: SheetProblem,
    detail = '',
  ) {
    super(detail ? `${problem}: ${detail}` : problem);
    this.name = 'SheetError';
  }
}

export const isSheetTime = (c: Cell): c is SheetTime => typeof c === 'object' && c !== null;
