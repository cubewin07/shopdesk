import type { OrderItem } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';

/** What a listing says about itself. `price`: null where it isn't known. */
export type ToPlace = Pick<OrderItem, 'name' | 'variant'> & { sku?: string | null; price: number | null };
export interface Suggestable {
  id: string;
  sku: string;
  name: string;
  active: boolean;
  sellable: number;
  prices: Record<string, number>;
}

/** Stock lists shorten what shop pages spell out: "nk cd" is "nắp kính chống dính". */
const SPELLED_OUT: [RegExp, string][] = [
  [/\bnk\b/g, 'nap kinh'],
  [/\bcd\b/g, 'chong dinh'],
  [/\bq\./g, 'quai '],
  [/\bc\./g, 'can '],
  [/(\d) ?d\b/g, '$1 day'],
  [/\bstandar\w*/g, 'standard'],
  [/\bplush\b/g, 'plus'],
  [/\bvung\b/g, 'nap'],
  [/\b(?:khong|0) nap\b/g, 'khongnap'],
  [/\bfive star\b/g, 'fivestar'],
  [/\bkims cook\b/g, 'kimscook'],
  [/\bh\.?t\.? cook\b/g, 'htcook'],
  [/(\d) ?(lop|day|mon|noi)\b/g, '$1$2'],
  [/\bx(\d\d)\b/g, 'xung $1'],
  [/\bc(\d\d)\b/g, 'chao $1'],
];
const KINDS = new Set(['nap', 'quanh', 'xung', 'chao', 'noi', 'bo', 'combo', 'tho', 'cuoc']);
const SETS = new Set(['bo', 'combo']);
/** Across, in cm, of what fits on a hob. */
const isSize = (n: string) => Number(n) >= 12 && Number(n) <= 40 && Number(n) % 2 === 0;

const plain = (s: string): string => SPELLED_OUT.reduce((t, [from, to]) => t.replace(from, to), normalizeVi(s));
const wordsOf = (s: string): string[] => plain(s).match(/[a-z]+\d+[a-z0-9]*|\d+[a-z]*|[a-z]+/g) ?? [];
const letters = (s: string): string => s.replace(/[^a-z0-9]/g, '');
const kindOf = (s: string): string | undefined => wordsOf(s).find((w) => KINDS.has(w));
const sizesOf = (s: string): Set<string> => new Set((normalizeVi(s).match(/(?<!\d)\d\d(?!\d)/g) ?? []).filter(isSize));
/** "… 20cm | 24cm | 28cm - 24cm - Mặc định" lists what there is, and ends with its own. */
function ownSizes(name: string): Set<string> {
  const last = name.split(/\s-\s*/).findLast((part) => !/^mac dinh$/.test(normalizeVi(part))) ?? name;
  for (const end of [last, name.slice(-14)]) {
    const own = sizesOf(end);
    if (own.size === 1) return own;
  }
  return sizesOf(name);
}
const all = (s: string, re: RegExp): Set<string> => new Set([...s.matchAll(re)].map((m) => m[1]!));

/** Sold in several sizes, and nothing says which one this is. A set has them all. */
export function lacksSize({ name, variant }: Pick<ToPlace, 'name' | 'variant'>): boolean {
  const said = normalizeVi(variant ?? '');
  return (said === '' || said === 'mac dinh') && !SETS.has(kindOf(name) ?? '') && sizesOf(name).size > 1;
}

/** Things that can't both be true of the same goods. An empty set: not said. */
type Facts = Record<'steel' | 'brand' | 'layers' | 'lid' | 'lidOf' | 'coated' | 'depth' | 'set', Set<string>>;
const WEIGHT: Record<keyof Facts, number> = { steel: 0.3, brand: 0.35, layers: 0.2, lid: 0.5, lidOf: 0.3, coated: 0.3, depth: 0.2, set: 0.35 };

/** `silent`: a stock list that doesn't mention a lid or a coating means there is none. A shop page may just not say. */
function factsOf(name: string, variant: string, silent: boolean): Facts {
  const [n, v] = [wordsOf(name).join(' '), wordsOf(variant).join(' ')];
  const both = `${n} ${v}`;
  const kind = kindOf(variant) ?? kindOf(name);
  const lidIn = (s: string) => (/\bkhongnap\b/.test(s) ? 'no' : /\bnap\b/.test(s) ? 'yes' : undefined);
  const lid = kind === 'nap' ? undefined : (lidIn(v) ?? lidIn(n) ?? (silent ? 'no' : undefined));
  const coated = /chong dinh|blackcube|to ong/.test(both) ? 'yes' : silent ? 'no' : undefined;
  // "cán" is a handle, "cạn" is shallow: without accents they are the same word.
  const depth = kind === 'chao' ? [...all(v || n, /\b(nong|can|sau)\b(?! (?:ong|dua|mu|duc|dai))/g)].map((d) => (d === 'nong' ? 'can' : d)) : [];
  return {
    steel: all(both, /\b(304|316|430)\b/g),
    brand: all(both, /\b(fivestar|kimscook|htcook|donghwa|fujihoro)\b/g),
    layers: all(both, /\b(\d(?:lop|day))\b/g),
    lid: new Set(lid && [lid]),
    lidOf: all(both, /\bnap (kinh|inox)\b/g),
    coated: new Set(coated && [coated]),
    depth: new Set(depth),
    set: new Set(kind && [String(SETS.has(kind))]),
  };
}
const FACTS = Object.keys(WEIGHT) as (keyof Facts)[];
const agreement = (a: Facts, b: Facts): number =>
  FACTS.reduce((sum, f) => (a[f].size === 0 || b[f].size === 0 ? sum : sum + ([...a[f]].some((x) => b[f].has(x)) ? WEIGHT[f] / 2 : -WEIGHT[f])), 0);

interface Known<T> {
  goods: T;
  words: Set<string>;
  sizes: Set<string>;
  kind: string | undefined;
  facts: Facts;
  /** What a buyer pays: the highest of its price lists. */
  price: number;
  sku: string;
}

/**
 * The goods a listing is most likely to be, best first. Only ever a suggestion for a person to confirm:
 * names are too alike to link by (design §3). A size that differs rules goods out.
 */
export function suggester<T extends Suggestable>(goods: readonly T[]): (l: ToPlace, limit?: number) => T[] {
  const spoken = (s: string) => new Set(wordsOf(s).filter((w) => !/^\d+(?:cm|m)?$/.test(w)));
  const known = goods
    .filter((g) => g.active)
    .map((g): Known<T> => {
      return { goods: g, words: spoken(g.name), sizes: ownSizes(g.name), kind: kindOf(g.name), facts: factsOf(g.name, '', true), price: Math.max(0, ...Object.values(g.prices)), sku: normalizeVi(g.sku) };
    });
  const seen = new Map<string, number>();
  for (const k of known) for (const w of k.words) seen.set(w, (seen.get(w) ?? 0) + 1);
  const rarity = (w: string) => Math.log(1 + known.length / (1 + (seen.get(w) ?? 0)));
  const weigh = (words: Iterable<string>) => [...words].reduce((sum, w) => sum + rarity(w), 0);

  return (l, limit = 3) => {
    if (lacksSize(l)) return [];
    const variant = l.variant ?? '';
    const words = spoken(`${l.name} ${variant}`);
    const own = sizesOf(variant);
    const sizes = own.size > 0 ? own : sizesOf(l.name);
    const kind = kindOf(variant) ?? kindOf(l.name);
    const facts = factsOf(l.name, variant, false);
    const said = normalizeVi(`${l.name} ${variant} ${l.sku ?? ''}`);
    const sku = letters(normalizeVi(l.sku ?? ''));
    const mine = weigh(words);
    const score = (k: Known<T>): number | null => {
      const shared = [...sizes].filter((s) => k.sizes.has(s)).length;
      if (sizes.size === 1 && k.sizes.size > 0 && shared === 0) return null;
      let s = weigh([...words].filter((w) => k.words.has(w))) / Math.sqrt(mine * weigh(k.words) || 1) + agreement(facts, k.facts);
      if (sizes.size > 0 && k.sizes.size > 0) s += (0.5 * shared) / new Set([...sizes, ...k.sizes]).size;
      if (kind && k.kind) s += kind === k.kind ? 0.25 : -0.25;
      if (l.price && k.price > 0) s += 0.35 * Math.max(0, (Math.min(l.price, k.price) / Math.max(l.price, k.price) - 0.6) / 0.4);
      if (k.goods.sellable > 0) s += 0.08;
      // Shops write "A1-B2" for what the stock list calls "A1+B2".
      if (sku && letters(k.sku) === sku) s += 1.5;
      else if (k.sku.length >= 5 && said.includes(k.sku)) s += 0.6;
      return s;
    };
    return known
      .flatMap((k) => {
        const s = score(k);
        return s !== null && s >= ENOUGH ? [{ goods: k.goods, s }] : [];
      })
      .toSorted((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => x.goods);
  };
}
/** Below this, nothing in the stock list resembles the listing. */
const ENOUGH = 0.8;
