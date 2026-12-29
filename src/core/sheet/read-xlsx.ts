import { SheetError, type Cell, type Sheet, type SheetLimits, type SheetRow } from './types';
import { scanXml } from './xml';
import { Zip } from './zip';

const DAY_MS = 86_400_000;
/** Excel's own date formats, by number. */
const isDateId = (id: number) => (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
/** "dd/mm/yyyy" is a date; "0.00", "#,##0 [$đ-42A]" and "0 "ngày"" are not. */
const isDateFormat = (code: string) => /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/general/gi, ''));

/** Reads every visible or hidden sheet of an .xlsx. Formulas are never run: their last stored value is used. */
export function readXlsx(buf: Buffer, limits: SheetLimits): Sheet[] {
  const zip = new Zip(buf, limits.unpackedBytes);
  const xml = (name: string) => zip.read(name)?.toString('utf8') ?? null;
  if (zip.has('EncryptedPackage')) throw new SheetError('password');
  const main = workbookPath(xml('_rels/.rels'));
  const workbook = xml(main);
  if (workbook === null) throw new SheetError('not_a_sheet', 'no workbook inside');
  const folder = main.slice(0, main.lastIndexOf('/') + 1);

  const found: { name: string; rel: string }[] = [];
  let from1904 = false;
  scanXml(workbook, {
    open: (name, a) => {
      if (name === 'sheet') found.push({ name: a.name ?? '', rel: a.id ?? '' });
      if (name === 'workbookPr') from1904 = a.date1904 === '1' || a.date1904 === 'true';
    },
  });
  const files = new Map<string, string>();
  let strings = `${folder}sharedStrings.xml`;
  let styles = `${folder}styles.xml`;
  scanXml(xml(`${folder}_rels/${main.slice(folder.length)}.rels`) ?? '', {
    open: (name, a) => {
      // A link to somewhere outside the file is never followed.
      if (name !== 'Relationship' || a.TargetMode === 'External' || !a.Target) return;
      const target = resolve(folder, a.Target);
      if (a.Id) files.set(a.Id, target);
      if (a.Type?.endsWith('/sharedStrings')) strings = target;
      if (a.Type?.endsWith('/styles')) styles = target;
    },
  });

  const shared = readStrings(xml(strings));
  const dated = readDateStyles(xml(styles));
  const budget = { rows: limits.rows, cells: limits.cells };
  return found.flatMap(({ name, rel }) => {
    const sheet = xml(files.get(rel) ?? '');
    // A chart sheet, or one that isn't there, holds no rows.
    return sheet === null ? [] : [{ name, rows: readRows(sheet, { shared, dated, from1904, columns: limits.columns, budget }) }];
  });
}

function workbookPath(rels: string | null): string {
  let path = 'xl/workbook.xml';
  if (rels) scanXml(rels, { open: (name, a) => void (name === 'Relationship' && a.Type?.endsWith('/officeDocument') && a.Target && (path = resolve('', a.Target))) });
  return path;
}

function resolve(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const out: string[] = [];
  for (const part of `${folder}${target}`.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

/** Text in a sheet writes some characters as `_x000D_`. */
const plain = (s: string) => (s.includes('_x') ? s.replace(/_x([0-9a-f]{4})_/gi, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))) : s);

function readStrings(xml: string | null): string[] {
  const out: string[] = [];
  let text = '';
  let inText = false;
  let phonetic = 0;
  scanXml(xml ?? '', {
    open: (name) => {
      if (name === 'si') text = '';
      else if (name === 'rPh') phonetic += 1;
      else if (name === 't') inText = phonetic === 0;
    },
    text: (t) => void (inText && (text += t)),
    close: (name) => {
      if (name === 'si') out.push(plain(text));
      else if (name === 'rPh') phonetic -= 1;
      else if (name === 't') inText = false;
    },
  });
  return out;
}

/** For each cell style, whether its numbers are dates. */
function readDateStyles(xml: string | null): boolean[] {
  const custom = new Map<number, boolean>();
  const out: boolean[] = [];
  let inCells = false;
  scanXml(xml ?? '', {
    open: (name, a) => {
      if (name === 'numFmt') custom.set(Number(a.numFmtId), isDateFormat(a.formatCode ?? ''));
      else if (name === 'cellXfs') inCells = true;
      else if (name === 'xf' && inCells) out.push(custom.get(Number(a.numFmtId)) ?? isDateId(Number(a.numFmtId)));
    },
    close: (name) => void (name === 'cellXfs' && (inCells = false)),
  });
  return out;
}

interface Context {
  shared: string[];
  dated: boolean[];
  from1904: boolean;
  columns: number;
  budget: { rows: number; cells: number };
}

function readRows(xml: string, c: Context): SheetRow[] {
  const rows: SheetRow[] = [];
  let line = 0;
  let cells: Cell[] = [];
  let column = -1;
  let type = 'n';
  let style = 0;
  let value = '';
  let taking = false;
  let phonetic = 0;
  scanXml(xml, {
    open: (name, a) => {
      switch (name) {
        case 'row': {
          const r = Number(a.r);
          line = Number.isInteger(r) && r > 0 ? r : line + 1;
          cells = [];
          column = -1;
          break;
        }
        case 'c':
          column = a.r ? columnOf(a.r) : column + 1;
          if (column >= c.columns) throw new SheetError('too_big', `column ${a.r ?? column}`);
          type = a.t ?? 'n';
          style = Number(a.s ?? 0);
          value = '';
          break;
        case 'v':
          taking = true;
          break;
        case 't':
          taking = phonetic === 0;
          break;
        case 'rPh':
          phonetic += 1;
      }
    },
    text: (t) => void (taking && (value += t)),
    close: (name) => {
      switch (name) {
        case 'v':
        case 't':
          taking = false;
          break;
        case 'rPh':
          phonetic -= 1;
          break;
        case 'c': {
          const cell = toCell(value, type, c.dated[style] ?? false, c);
          if (cell === null || column < 0) break;
          while (cells.length < column) cells.push(null);
          cells[column] = cell;
          break;
        }
        case 'row':
          if (cells.length === 0) break;
          c.budget.rows -= 1;
          c.budget.cells -= cells.length;
          if (c.budget.rows < 0) throw new SheetError('too_many_rows');
          if (c.budget.cells < 0) throw new SheetError('too_big', 'cells');
          rows.push({ line, cells });
      }
    },
  });
  return rows;
}

function columnOf(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i) & ~32; // capitals
    if (code < 65 || code > 90) break;
    n = n * 26 + code - 64;
  }
  return n - 1;
}

function toCell(value: string, type: string, dated: boolean, c: Context): Cell {
  if (type === 's') return value.trim() ? c.shared[Number(value)] || null : null; // a blank cell can still be marked as text
  if (type === 'inlineStr') return plain(value) || null;
  if (type === 'str' || type === 'e') return plain(value) || null; // a formula's text, or an error such as #N/A
  if (type === 'b') return value === '1';
  const v = value.trim();
  if (!v) return null;
  if (type === 'd') return isoCell(v);
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  // 580000000000000001 is a code. As a number its last digits would change.
  if (!Number.isSafeInteger(n) && /^\d+$/.test(v)) return v;
  return dated && n >= 1 ? wallOf(n, c.from1904) : n;
}

function isoCell(v: string): Cell {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}(?::\d{2})?))?/.exec(v);
  return m ? { wall: `${m[1]}T${(m[2] ?? '00:00').padEnd(8, ':00')}` } : v;
}

/** Excel counts days from the end of 1899 (some Macs: from 1904), with the time as the fraction. */
function wallOf(serial: number, from1904: boolean): Cell {
  const ms = Math.round((serial * DAY_MS) / 1000) * 1000 + (from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30));
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999 ? serial : { wall: d.toISOString().slice(0, 19) };
}
