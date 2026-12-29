import { headerKey } from './columns';
import { PLATFORMS, type Platform } from '../domain';
import { CostsStore } from '../finance/costs-store';
import type { CostInput, CostKind } from '../finance/types';
import { normalizeVi } from '../policy/normalize';
import type { SheetRow } from '../sheet/types';
import type { VnDate } from '../stats/period';
import { ShopsRepo } from '../store/shops-repo';
import { SAMPLES, type ImportJob, type Outcome } from './outcome';
import { isTotalRow, Skips, Unreadable, type Table } from './table';
import { monthOf } from './values';

/** What the owner's own words for a cost mean. A word that isn't here makes it "other", with the word kept in the note. */
const KIND_WORDS: [CostKind, RegExp][] = [
  ['ads', /\b(quang cao|qc|ads?|marketing)\b/],
  ['rent', /\b(mat bang|thue nha|thue kho|tien nha|tien kho|rent)\b/],
  ['wages', /\b(luong|nhan cong|nhan vien|wages?|salary)\b/],
  ['packaging', /\b(dong goi|bao bi|thung|hop carton|bang keo|packaging)\b/],
  ['shipping', /\b(van chuyen|ship|shipping|giao hang)\b/],
];
type FileCost = CostInput & { line: number };

/** Ad spend, or any other cost, by day or by month. */
export function importCosts({ db, table: t, options, shop, fileAt, importId }: ImportJob): Outcome {
  const skips = new Skips();
  const ads = options.kind === 'ads';
  const owners = ownersOf(db);
  // Some reports write money spent below zero. If every amount is, that is what it means.
  const amounts = t.rows.filter((r) => !isTotalRow(r)).map((r) => t.money(r, 'amount')).filter((v) => typeof v === 'number' && v !== 0) as number[];
  const flip = amounts.length > 0 && amounts.every((v) => v < 0) ? -1 : 1;

  const costs: FileCost[] = [];
  for (const r of t.rows) {
    if (isTotalRow(r)) {
      skips.add(r, 'total_row');
      continue;
    }
    const cost = skips.read(r, (): FileCost => {
      const amount = t.amount(r, 'amount');
      if (amount === null) throw new Unreadable('no_amount');
      if (amount * flip < 0) throw new Unreadable('negative', t.cell(r, 'amount'));
      t.onlyVnd(r);
      const type = t.text(r, 'type');
      const kind: CostKind = ads ? 'ads' : kindOf(`${type} ${type ? '' : t.text(r, 'note')}`);
      const note = [kind === 'other' && type, t.text(r, 'note')].filter(Boolean).join(': ').slice(0, 200);
      const named = t.text(r, 'owner');
      const owner = named ? owners.get(headerKey(named)) : shop ? { shopId: shop.id } : {};
      if (!owner) throw new Unreadable('unknown_owner', named);
      return { line: r.line, kind, amount: amount * flip || 0, ...dayOf(t, r, options.month), ...owner, ...(note && { note }) };
    });
    if (cost) costs.push(cost);
  }

  const store = new CostsStore(db);
  // `updated_at` moves when the owner corrects a row by hand; a file never undoes that.
  const find = db.prepare('SELECT id, amount, created_at <> updated_at AS edited, (SELECT file_at FROM imports i WHERE i.id = import_id) AS fileAt FROM costs WHERE natural_key = ?');
  const correct = db.prepare('UPDATE costs SET amount = ?, import_id = ? WHERE id = ?');
  const n = { added: 0, known: 0, updated: 0 };
  let differ = 0;
  const seen = new Map<string, number>();
  const fresh: (CostInput & { naturalKey: string })[] = [];
  for (const { line: _line, ...c } of costs) {
    const key = ['file', c.kind, c.shopId ?? c.platform ?? '', c.spread, c.onDay, normalizeVi(c.note ?? '')].join('|');
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    const naturalKey = `${key}|${nth}`;
    // Added next to another file's: found again by the time this file was made.
    const ownKey = `${naturalKey}|${fileAt}`;
    const there = (find.get(ownKey) ?? find.get(naturalKey)) as { id: string; amount: number; edited: 0 | 1; fileAt: string | null } | undefined;
    const other = there !== undefined && there.amount !== c.amount && !there.edited;
    if (other) differ += 1;
    if (!there || (options.addToKnown && (other || there.fileAt !== fileAt))) {
      n.added += 1;
      fresh.push({ ...c, naturalKey: there ? ownKey : naturalKey });
      continue;
    }
    n.known += 1;
    if (there.amount === c.amount || there.edited || (there.fileAt ?? '') >= fileAt) continue;
    correct.run(c.amount, importId, there.id);
    n.updated += 1;
  }
  const days = fresh.length > 0 ? daysWithAds(db, fresh) : 0;
  store.addFromFile(fresh, importId);

  const onDays = costs.map((c) => c.onDay).toSorted();
  return {
    ...n,
    skips,
    notes: [...(differ > 0 ? [{ code: 'costs_differ' as const, count: differ }] : []), ...(days > 0 ? [{ code: 'ads_overlap' as const, days }] : [])],
    samples: costs.slice(0, SAMPLES).map((c) => ({ at: c.onDay, title: c.note ?? '', detail: '', amount: c.amount, cost: c.kind })),
    ...(onDays.length > 0 && { coversFrom: onDays[0]!, coversTo: onDays.at(-1)! }),
  };
}

const kindOf = (text: string): CostKind => KIND_WORDS.find(([, words]) => words.test(normalizeVi(text)))?.[0] ?? 'other';

function dayOf(t: Table, r: SheetRow, month: string | undefined): Pick<CostInput, 'onDay' | 'spread'> {
  if (!t.has('day')) return { onDay: `${month}-01`, spread: 'month' };
  const whole = monthOf(t.cell(r, 'day'));
  if (whole) return { onDay: whole, spread: 'month' };
  const { day } = t.date(r, 'day');
  // Excel turns a typed 11/2026 into 01/11/2026. Under "Tháng" that is the month, not one day of it.
  return { onDay: day, spread: day.endsWith('-01') && /^(thang|month)/.test(headerKey(t.header('day'))) ? 'month' : 'day' };
}

/** What a file may call a shop or a platform. A name two shops share says nothing. */
function ownersOf(db: ImportJob['db']): Map<string, Pick<CostInput, 'shopId' | 'platform'> | undefined> {
  const out = new Map<string, Pick<CostInput, 'shopId' | 'platform'> | undefined>();
  const names: Partial<Record<Platform, string[]>> = { shopee: ['Shopee'], tiktok: ['TikTok', 'TikTok Shop', 'Tiktokshop'], lazada: ['Lazada'] };
  for (const s of new ShopsRepo(db).list()) {
    const key = headerKey(s.displayName);
    out.set(key, out.has(key) ? undefined : { shopId: s.id });
  }
  for (const platform of PLATFORMS) for (const name of names[platform] ?? []) out.set(headerKey(name), { platform });
  for (const shared of ['Chung', 'Tất cả', 'Chung cho mọi shop']) out.set(headerKey(shared), {});
  return out;
}

/** On how many of these days ad costs from elsewhere are already there for the same owner. */
function daysWithAds(db: ImportJob['db'], fresh: readonly CostInput[]): number {
  const find = db.prepare("SELECT 1 FROM costs WHERE kind = 'ads' AND COALESCE(shop_id, '') = ? AND COALESCE(platform, '') = ? AND (on_day = ? OR ((spread = 'month' OR ? = 'month') AND substr(on_day, 1, 7) = substr(?, 1, 7))) LIMIT 1");
  const days = new Set<VnDate>();
  for (const c of fresh) if (c.kind === 'ads' && find.get(c.shopId ?? '', c.platform ?? '', c.onDay, c.spread, c.onDay)) days.add(c.onDay);
  return days.size;
}
