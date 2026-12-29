/** Markup that is already safe to put in a page. */
export class Html {
  constructor(readonly text: string) {}
}
type Part = Html | string | number | false | null | undefined | readonly Part[];

const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const textOf = (p: Part): string => {
  if (p === false || p === null || p === undefined) return '';
  if (p instanceof Html) return p.text;
  if (typeof p === 'object') return p.map(textOf).join('');
  return String(p).replace(/[&<>"']/g, (c) => ESCAPED[c]!);
};

/** A template whose values are always escaped: product and shop names come from the platforms. */
export const html = (strings: TemplateStringsArray, ...parts: Part[]): Html => new Html(strings.reduce((out, s, i) => out + textOf(parts[i - 1]) + s, '').toString());
