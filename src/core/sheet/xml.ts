import { SheetError } from './types';

export type Attrs = Record<string, string>;
export interface XmlHandler {
  /** `name` comes without its namespace prefix. */
  open?(name: string, attrs: Attrs): void;
  close?(name: string): void;
  text?(text: string): void;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const local = (name: string) => name.slice(name.indexOf(':') + 1);

function unescape(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return NAMED[code] ?? whole;
    const n = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

/**
 * Walks through XML from start to end. Only the five entities XML itself has are known: a document that defines
 * its own (which can expand without end, or read other files) is refused.
 */
export function scanXml(xml: string, h: XmlHandler): void {
  let at = 0;
  while (at < xml.length) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) return;
    if (lt > at) h.text?.(unescape(xml.slice(at, lt)));
    if (xml.startsWith('<!--', lt)) at = after(xml, '-->', lt);
    else if (xml.startsWith('<![CDATA[', lt)) {
      at = after(xml, ']]>', lt);
      h.text?.(xml.slice(lt + 9, at - 3));
    } else if (xml.startsWith('<?', lt)) at = after(xml, '?>', lt);
    else if (xml.startsWith('<!', lt)) throw new SheetError('broken', 'document type');
    else if (xml[lt + 1] === '/') {
      at = after(xml, '>', lt);
      h.close?.(local(xml.slice(lt + 2, at - 1).trimEnd()));
    } else at = openTag(xml, lt, h);
  }
}

const SPACE = 32;
/** Reads one tag from its "<" and returns where it ends. A ">" inside quotes doesn't end it. */
function openTag(xml: string, lt: number, h: XmlHandler): number {
  let i = lt + 1;
  while (i < xml.length && xml.charCodeAt(i) > SPACE && xml[i] !== '>' && xml[i] !== '/') i += 1;
  const name = local(xml.slice(lt + 1, i));
  const attrs: Attrs = {};
  for (;;) {
    while (xml.charCodeAt(i) <= SPACE) i += 1;
    const ch = xml[i];
    if (ch === undefined) throw new SheetError('broken', 'cut short');
    if (ch === '>') {
      h.open?.(name, attrs);
      return i + 1;
    }
    if (ch === '/') {
      if (xml[i + 1] !== '>') throw new SheetError('broken', 'tag');
      h.open?.(name, attrs);
      h.close?.(name);
      return i + 2;
    }
    const eq = xml.indexOf('=', i);
    let from = eq + 1;
    while (xml.charCodeAt(from) <= SPACE) from += 1;
    const quote = xml[from];
    const end = eq < 0 || (quote !== '"' && quote !== "'") ? -1 : xml.indexOf(quote, from + 1);
    if (end < 0) throw new SheetError('broken', 'attribute');
    attrs[local(xml.slice(i, eq).trimEnd())] = unescape(xml.slice(from + 1, end));
    i = end + 1;
  }
}

function after(xml: string, end: string, from: number): number {
  const i = xml.indexOf(end, from);
  if (i < 0) throw new SheetError('broken', 'cut short');
  return i + end.length;
}

/** For writing. Characters XML can't hold are dropped. */
export const escapeXml = (s: string): string =>
  // oxlint-disable-next-line no-control-regex -- these are what must go
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
