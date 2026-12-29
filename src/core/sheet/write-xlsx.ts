import { escapeXml } from './xml';
import { writeZip } from './zip';

/** `money`: whole đồng with thousands apart. `percent`: 0,25 shows as 25%. Dates show in Vietnam time. */
export type ColumnFormat = 'text' | 'number' | 'money' | 'percent' | 'date' | 'datetime';

export interface OutColumn {
  header: string;
  /** In characters. Left out: from the header and the format. */
  width?: number;
  /** `text` when left out. A cell whose value doesn't suit it is written as what it is. */
  format?: ColumnFormat;
}

/**
 * Null leaves the cell empty: that is how something unknown is written, never as 0.
 * A date is a `Date`, or for the `date` format also a day `YYYY-MM-DD`.
 */
export type OutCell = string | number | boolean | Date | null;

export interface OutSheet {
  name: string;
  columns: OutColumn[];
  rows: OutCell[][];
}

/** `decimal` is a `number` that isn't whole. */
type CellFormat = ColumnFormat | 'decimal';
const FORMATS: CellFormat[] = ['text', 'number', 'money', 'percent', 'date', 'datetime', 'decimal'];
/** Style numbers: 0 plain, 1 header, then one per format. */
const HEADER_STYLE = 1;
const styleOf = (f: CellFormat) => FORMATS.indexOf(f) + 2;
const NUM_FMT: Record<CellFormat, number> = { text: 49, number: 3, money: 3, percent: 10, date: 165, datetime: 166, decimal: 4 };
const WIDTH: Record<ColumnFormat, number> = { text: 24, number: 12, money: 16, percent: 10, date: 12, datetime: 18 };
const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const MAX_TEXT = 32_767;
const PIECE = 5000;

const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/**
 * Makes an .xlsx: one bold, frozen header row per sheet and typed cells. Text is always written as text,
 * so a buyer's "=HYPERLINK(…)" shows as those characters and never runs.
 */
export function writeXlsx(sheets: readonly OutSheet[]): Uint8Array {
  if (sheets.length === 0) throw new Error('a workbook needs a sheet');
  const names = uniqueNames(sheets.map((s) => s.name));
  const list = sheets.map((_s, i) => i + 1);
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PKG}/relationships">${list.map((n) => `<Relationship Id="rId${n}" Type="${REL}/worksheet" Target="worksheets/sheet${n}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': stylesXml(),
  };
  return writeZip([
    ...Object.entries(files).map(([name, xml]) => ({ name, data: Buffer.from(HEAD + xml, 'utf8') })),
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]);
}

function stylesXml(): string {
  const xf = (numFmt: number, more = '') => `<xf numFmtId="${numFmt}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"${more}/>`;
  return `<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${FORMATS.length + 2}">${xf(0)}<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${FORMATS.map((f) => xf(NUM_FMT[f], f === 'text' ? ' quotePrefix="1"' : '')).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

function sheetXml(s: OutSheet): Buffer {
  const cols = s.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? Math.max(WIDTH[c.format ?? 'text'], Math.min(60, c.header.length + 3))}" customWidth="1"/>`).join('');
  const header = s.columns.map((c, i) => textCell(`${letters(i)}1`, c.header, HEADER_STYLE)).join('');
  const row = (cells: OutCell[], r: number) => `<row r="${r}">${s.columns.map((c, i) => cellXml(`${letters(i)}${r}`, cells[i] ?? null, c.format ?? 'text')).join('')}</row>`;
  const parts = [
    Buffer.from(`${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols && `<cols>${cols}</cols>`}<sheetData><row r="1">${header}</row>`),
  ];
  // In pieces: one string can't hold a very long sheet.
  for (let from = 0; from < s.rows.length; from += PIECE) parts.push(Buffer.from(s.rows.slice(from, from + PIECE).map((cells, i) => row(cells, from + i + 2)).join('')));
  parts.push(Buffer.from('</sheetData></worksheet>'));
  return Buffer.concat(parts);
}

const textCell = (ref: string, text: string, style: number) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text.slice(0, MAX_TEXT))}</t></is></c>`;
const numberCell = (ref: string, n: number, format: CellFormat) => `<c r="${ref}" s="${styleOf(format)}"><v>${n}</v></c>`;

function cellXml(ref: string, value: OutCell, format: ColumnFormat): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  if (typeof value === 'number') return Number.isFinite(value) ? numberCell(ref, value, format === 'money' || format === 'percent' ? format : Number.isInteger(value) ? 'number' : 'decimal') : '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const serial = (value.getTime() + VN_OFFSET_MS - EPOCH) / DAY_MS;
    return format === 'date' ? numberCell(ref, Math.floor(serial), 'date') : numberCell(ref, Number(serial.toFixed(8)), 'datetime');
  }
  if (format === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return numberCell(ref, (Date.parse(`${value}T00:00:00Z`) - EPOCH) / DAY_MS, 'date');
  return textCell(ref, value, styleOf('text'));
}

/** Excel allows 31 characters, none of []:*?/\, and no two the same. */
function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = raw.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 31 - ` (${n})`.length)} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
}
