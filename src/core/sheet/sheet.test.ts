import { deflateRawSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { readSheets } from './read';
import { SHEET_LIMITS, SheetError, type SheetProblem } from './types';
import { writeXlsx } from './write-xlsx';
import { scanXml } from './xml';
import { writeZip, Zip } from './zip';

const text = (s: string) => new TextEncoder().encode(s);
const csv = (s: string) => readSheets(text(s))[0]!.rows;
const problem = (run: () => unknown): SheetProblem | null => {
  try {
    run();
    return null;
  } catch (e) {
    if (e instanceof SheetError) return e.problem;
    throw e;
  }
};

/** A workbook written by hand, so that it can hold what Excel writes and our own writer doesn't. */
const book = (o: { sheet: string; shared?: string; styles?: string; workbookPr?: string; rels?: string }) =>
  writeZip(
    Object.entries({
      '[Content_Types].xml': '<Types/>',
      'xl/workbook.xml': `<workbook xmlns:r="r">${o.workbookPr ?? ''}<sheets><sheet name="Đơn &amp; hàng" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet1.xml"/>${o.rels ?? ''}</Relationships>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${o.sheet}</sheetData></worksheet>`,
      ...(o.shared && { 'xl/sharedStrings.xml': `<sst>${o.shared}</sst>` }),
      ...(o.styles && { 'xl/styles.xml': `<styleSheet>${o.styles}</styleSheet>` }),
    }).map(([name, data]) => ({ name, data: Buffer.from(data) })),
  );

describe('xlsx', () => {
  test('shared, rich and inline text, numbers, yes/no, dates, a formula’s stored value and its error', () => {
    const [sheet] = readSheets(
      book({
        shared: '<si><t>Chảo vân đá</t></si><si><r><t>Nồi </t></r><r><t>inox</t></r><rPh><t>x</t></rPh></si>',
        styles: '<numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy\\ hh:mm"/><numFmt numFmtId="171" formatCode="#,##0\\ &quot;đồng&quot;[$₫-42A]"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="14"/><xf numFmtId="171"/></cellXfs>',
        sheet: `<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="D3" t="inlineStr"><is><t>A &lt; B</t></is></c></row>
          <row r="7"><c r="A7" s="1"><v>46385.586805555555</v></c><c r="B7" s="2"><v>46385</v></c><c r="C7" s="3"><v>199000</v></c><c r="D7" t="b"><v>1</v></c><c r="E7"><f>1+1</f><v>2</v></c><c r="F7" t="e"><v>#N/A</v></c><c r="G7"><v>580000000000000001</v></c><c r="H7" t="d"><v>2026-12-29T08:00</v></c></row><row r="9"/>`,
      }),
    );
    expect(sheet).toEqual({
      name: 'Đơn & hàng',
      rows: [
        { line: 3, cells: ['Chảo vân đá', 'Nồi inox', null, 'A < B'] },
        { line: 7, cells: [{ wall: '2026-12-29T14:05:00' }, { wall: '2026-12-29T00:00:00' }, 199000, true, 2, '#N/A', '580000000000000001', { wall: '2026-12-29T08:00:00' }] },
      ],
    });
  });

  test('a blank cell marked as text is empty, not the first text of the file', () => {
    const [s] = readSheets(book({ shared: '<si><t>Mã đơn hàng</t></si>', sheet: '<row><c t="s"><v>0</v></c><c t="s"/><c t="s"><v></v></c><c><v>5</v></c></row>' }));
    expect(s!.rows).toEqual([{ line: 1, cells: ['Mã đơn hàng', null, null, 5] }]);
  });

  test('a Mac workbook counts its days from 1904', () => {
    const [s] = readSheets(book({ workbookPr: '<workbookPr date1904="1"/>', styles: '<cellXfs><xf numFmtId="14"/></cellXfs>', sheet: '<row><c s="0"><v>44923</v></c></row>' }));
    expect(s!.rows).toEqual([{ line: 1, cells: [{ wall: '2026-12-29T00:00:00' }] }]);
  });

  test('what comes out of the writer reads back the same, with real numbers and dates in Vietnam time', () => {
    const file = writeXlsx([
      {
        name: 'Đơn hàng',
        columns: [{ header: 'Mã đơn' }, { header: 'Ngày', format: 'date' }, { header: 'Lúc', format: 'datetime' }, { header: 'Doanh thu', format: 'money', width: 20 }, { header: 'Tỉ lệ', format: 'percent' }, { header: 'Ghi chú' }],
        rows: [
          ['580000000000000001', '2026-12-29', new Date('2026-12-28T18:30:00Z'), 199000, 0.25, '=HYPERLINK("http://x")'],
          ['B', new Date('2026-12-28T18:30:00Z'), null, null, 0, ' "a" & <b>\u0000 '],
        ],
      },
      { name: 'đơn hàng', columns: [{ header: 'A' }], rows: [] },
      { name: '[2026]/12', columns: [{ header: 'A' }], rows: [[1.5]] },
    ]);
    const sheets = readSheets(file);
    expect(sheets.map((s) => s.name)).toEqual(['Đơn hàng', 'đơn hàng (2)', '2026  12']);
    expect(sheets[0]!.rows).toEqual([
      { line: 1, cells: ['Mã đơn', 'Ngày', 'Lúc', 'Doanh thu', 'Tỉ lệ', 'Ghi chú'] },
      { line: 2, cells: ['580000000000000001', { wall: '2026-12-29T00:00:00' }, { wall: '2026-12-29T01:30:00' }, 199000, 0.25, '=HYPERLINK("http://x")'] },
      { line: 3, cells: ['B', { wall: '2026-12-29T00:00:00' }, null, null, 0, ' "a" & <b> '] },
    ]);
    expect(new Zip(Buffer.from(file), 1e6).read('xl/worksheets/sheet1.xml')!.toString()).not.toContain('<f>');
  });

  test('links to other files are not followed', () => {
    const file = book({ sheet: '<row><c t="s"><v>0</v></c></row>', rels: '<Relationship Id="rId9" Type="x/sharedStrings" TargetMode="External" Target="file:///etc/passwd"/>', shared: '<si><t>đúng</t></si>' });
    expect(readSheets(file)[0]!.rows[0]!.cells).toEqual(['đúng']);
  });

  test('a document that defines its own entities is refused', () => {
    expect(problem(() => scanXml('<!DOCTYPE a [<!ENTITY b "bbbb">]><a>&b;</a>', {}))).toBe('broken');
  });

  test('a ">" inside quotes does not end a tag', () => {
    const seen: unknown[] = [];
    scanXml('<a b="[>9]0" c="&#x111;"/>', { open: (n, a) => seen.push([n, a]) });
    expect(seen).toEqual([['a', { b: '[>9]0', c: 'đ' }]]);
  });

  test('a small file that unpacks to a huge one stops at the limit, whatever size it claims', () => {
    const limits = { ...SHEET_LIMITS, unpackedBytes: 1_000_000 };
    const bomb = book({ sheet: `<row><c t="inlineStr"><is><t>${'0'.repeat(5_000_000)}</t></is></c></row>` });
    expect(bomb.length).toBeLessThan(20_000);
    expect(problem(() => readSheets(bomb, limits))).toBe('too_big');
    // The same file, lying about its size in the file list.
    const lie = Buffer.from(bomb);
    for (let i = lie.indexOf('PK\u0001\u0002', 0, 'latin1'); i >= 0; i = lie.indexOf('PK\u0001\u0002', i + 4, 'latin1')) lie.writeUInt32LE(10, i + 24);
    expect(problem(() => readSheets(lie, limits))).toBe('too_big');
  });

  test('rows, columns and file size have limits', () => {
    const rows = book({ sheet: '<row><c><v>1</v></c></row>'.repeat(4) });
    expect(problem(() => readSheets(rows, { ...SHEET_LIMITS, rows: 3 }))).toBe('too_many_rows');
    expect(problem(() => readSheets(rows, { ...SHEET_LIMITS, rows: 4 }))).toBeNull();
    expect(problem(() => readSheets(rows, { ...SHEET_LIMITS, fileBytes: 10 }))).toBe('too_big');
    expect(problem(() => readSheets(book({ sheet: '<row><c r="XFD1"><v>1</v></c></row>' })))).toBe('too_big');
    expect(problem(() => readSheets(text('a\nb\nc'), { ...SHEET_LIMITS, rows: 2 }))).toBe('too_many_rows');
  });

  test('says what is wrong with a file it can’t read', () => {
    const good = Buffer.from(writeXlsx([{ name: 'A', columns: [{ header: 'A' }], rows: [['b']] }]));
    expect(problem(() => readSheets(good.subarray(0, good.length - 40)))).toBe('broken');
    const flipped = Buffer.from(good);
    const at = flipped.indexOf('xl/worksheets/sheet1.xml') + 30;
    flipped[at] = flipped[at]! ^ 0xff;
    expect(problem(() => readSheets(flipped))).toBe('broken');
    const locked = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(100), Buffer.from('EncryptedPackage', 'utf16le')]);
    expect(problem(() => readSheets(locked))).toBe('password');
    expect(problem(() => readSheets(Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(100)])))).toBe('old_format');
    expect(problem(() => readSheets(writeZip([{ name: 'word/document.xml', data: Buffer.from('<a/>') }])))).toBe('not_a_sheet');
    expect(problem(() => readSheets(text('<html><table>')))).toBe('not_a_sheet');
    expect(problem(() => readSheets(text('')))).toBe('empty');
    expect(problem(() => readSheets(text(' \n;;\n')))).toBe('empty');
  });

  test('a file kept as it is inside the archive reads too', () => {
    const data = Buffer.from('<a/>');
    const zipped = writeZip([{ name: 'a.xml', data }]);
    expect(zipped.includes(deflateRawSync(data))).toBe(true);
    expect(new Zip(zipped, 100).read('A.xml')!.toString()).toBe('<a/>');
    expect(new Zip(zipped, 100).read('b.xml')).toBeNull();
  });
});

describe('csv', () => {
  test.each([',', ';', '\t'])('cut by %j, with or without a byte order mark', (s) => {
    const body = `Mã${s}Tên${s}Tiền\r\n1${s}"Chảo${s} ""đá"""${s}1.234.567\r\n`;
    const rows = [
      { line: 1, cells: ['Mã', 'Tên', 'Tiền'] },
      { line: 2, cells: ['1', `Chảo${s} "đá"`, '1.234.567'] },
    ];
    expect(csv(body)).toEqual(rows);
    expect(csv(`\ufeff${body}`)).toEqual(rows);
    expect(readSheets(Buffer.from(`\ufeff${body}`, 'utf16le'))[0]!.rows).toEqual(rows);
  });

  test('a row keeps its line number when a cell before it spans lines', () => {
    expect(csv('a,b\n"x\ny",1\n\nz,2').map((r) => r.line)).toEqual([1, 2, 5]);
  });

  test('tricks that keep Excel from rounding a code are undone', () => {
    expect(csv('a,b\n="0123",580000000000000001\t\n').at(-1)!.cells).toEqual(['0123', '580000000000000001']);
  });

  test('sep= says it outright', () => {
    expect(csv('sep=|\na|b,c\n')).toEqual([{ line: 2, cells: ['a', 'b,c'] }]);
  });

  test('an old encoding or an unclosed quote is refused, never garbled', () => {
    expect(problem(() => readSheets(Buffer.from([0x43, 0x68, 0xe1, 0x6f, 0x2c, 0x31])))).toBe('encoding');
    expect(problem(() => csv('a,"b\nc,d'))).toBe('broken');
  });
});
