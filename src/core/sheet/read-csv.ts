import { SheetError, type Sheet, type SheetLimits, type SheetRow } from './types';

const SEPARATORS = [',', ';', '\t'] as const;

export function decodeText(buf: Buffer): string {
  const encoding = buf[0] === 0xff && buf[1] === 0xfe ? 'utf-16le' : buf[0] === 0xfe && buf[1] === 0xff ? 'utf-16be' : 'utf-8';
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(buf); // drops the byte order mark
  } catch {
    throw new SheetError('encoding');
  }
}

/** Reads a .csv. Every cell is text; `line` is where the row starts, also when a cell above it spans lines. */
export function readCsv(text: string, limits: SheetLimits): Sheet[] {
  const told = /^sep=(.)\r?\n/i.exec(text);
  const separator = told?.[1] ?? guessSeparator(text);
  const rows: SheetRow[] = [];
  let line = 1;
  let start = 1;
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    cells.push(cell);
    cell = '';
    if (cells.length > limits.columns) throw new SheetError('too_big', 'columns');
  };
  const endRow = () => {
    endCell();
    if (cells.some((c) => c.trim() !== '')) {
      if (rows.length >= limits.rows) throw new SheetError('too_many_rows');
      rows.push({ line: start, cells: cells.map(clean) });
    }
    cells = [];
  };
  let i = 0;
  if (told) {
    i = told[0].length;
    line = start = 2;
  }
  while (i < text.length) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 2;
        continue;
      }
      if (ch === '"') quoted = false;
      else {
        if (ch === '\n') line += 1;
        cell += ch;
      }
    } else if (ch === '"' && (cell === '' || cell === '=')) quoted = true;
    else if (ch === separator) endCell();
    else if (ch === '\n' || (ch === '\r' && text[i + 1] !== '\n')) {
      endRow();
      line += 1;
      start = line;
    } else if (ch !== '\r') cell += ch;
    i += 1;
  }
  if (quoted) throw new SheetError('broken', 'a quote is never closed');
  if (cell !== '' || cells.length > 0) endRow();
  return [{ name: '', rows }];
}

/** `="0123"` and a tab after a long code are how exports stop Excel from rounding it. */
function clean(cell: string): string | null {
  const v = (cell.startsWith('=') && /^=[\w./ -]*$/.test(cell) ? cell.slice(1) : cell).trim();
  return v === '' ? null : v;
}

/** The one that cuts the first lines into the most columns, the same number each time. */
function guessSeparator(text: string): string {
  const lines = text
    .slice(0, 100_000)
    .replace(/"[^"]*"/g, '')
    .split(/\r?\n|\r/)
    .filter((l) => l.trim())
    .slice(0, 30);
  let best: string = ',';
  let bestScore = 0;
  for (const s of SEPARATORS) {
    const counts = lines.map((l) => l.split(s).length - 1).filter((n) => n > 0);
    const usual = counts.toSorted((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0;
    const score = counts.filter((n) => n === usual).length * usual;
    if (score > bestScore) [best, bestScore] = [s, score];
  }
  return best;
}
