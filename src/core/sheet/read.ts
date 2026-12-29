import { decodeText, readCsv } from './read-csv';
import { readXlsx } from './read-xlsx';
import { SHEET_LIMITS, SheetError, type Sheet, type SheetLimits } from './types';

const utf16 = (s: string) => Buffer.from(s, 'utf16le');

/**
 * Reads an .xlsx or .csv file into rows. What it is, is told from its content, not its name.
 * Throws a `SheetError` that says why it can't be read.
 */
export function readSheets(data: Uint8Array, limits: SheetLimits = SHEET_LIMITS): Sheet[] {
  if (data.byteLength > limits.fileBytes) throw new SheetError('too_big', `${data.byteLength} bytes`);
  if (data.byteLength === 0) throw new SheetError('empty');
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const sheets = readKnown(buf, limits);
  if (sheets.every((s) => s.rows.length === 0)) throw new SheetError('empty');
  return sheets;
}

function readKnown(buf: Buffer, limits: SheetLimits): Sheet[] {
  const magic = buf.length >= 4 ? buf.readUInt32BE(0) : 0;
  if (magic === 0x504b0304) return readXlsx(buf, limits);
  if (magic === 0xd0cf11e0) {
    // The old container of Office: an .xls, or an .xlsx locked with a password.
    throw new SheetError(buf.includes(utf16('EncryptedPackage')) ? 'password' : 'old_format');
  }
  const text = decodeText(buf);
  // Some banks and web pages save a web page as ".xls".
  if (text.includes('\0') || /^\s*(<|%PDF|\{|\[)/.test(text)) throw new SheetError('not_a_sheet');
  return readCsv(text, limits);
}
