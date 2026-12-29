import { SheetError } from './types';

export type Attrs = Record<string, string>;
export interface XmlHandler {
  /** `name` comes without its namespace prefix. */
  open?(name: string, attrs: Attrs): void;
  close?(name: string): void;
  text?(text: string): void;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ATTR = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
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
    else {
      at = tagEnd(xml, lt);
      if (xml[lt + 1] === '/') h.close?.(local(xml.slice(lt + 2, at - 1).trim()));
      else {
        const empty = xml[at - 2] === '/';
        const tag = xml.slice(lt + 1, at - (empty ? 2 : 1));
        const space = tag.search(/\s/);
        const name = local(space < 0 ? tag : tag.slice(0, space));
        const attrs: Attrs = {};
        if (space >= 0) for (const m of tag.slice(space).matchAll(ATTR)) attrs[local(m[1]!)] = unescape(m[2] ?? m[3] ?? '');
        h.open?.(name, attrs);
        if (empty) h.close?.(name);
      }
    }
  }
}

/** A ">" inside quotes doesn't end the tag. */
function tagEnd(xml: string, from: number): number {
  let end = after(xml, '>', from);
  while (oddQuotes(xml, from, end)) end = after(xml, '>', end);
  return end;
}

function oddQuotes(xml: string, from: number, to: number): boolean {
  let odd = false;
  for (let i = xml.indexOf('"', from); i >= 0 && i < to; i = xml.indexOf('"', i + 1)) odd = !odd;
  return odd;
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
