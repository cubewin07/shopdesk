import { z } from 'zod';
import type { PlatformReturn, ReturnStage } from '../types';
import type { PageRequest, PageResponse } from './page-api';

/** docs/platforms/shopee.md → Returns. */
const PATH = '/api/v4/seller_center/return/return_list/get_exceptional_case_list';
const TAB = { return: 1, failed_delivery: 3 } as const;
/** By deadline puts those that wait for the shop first; by request date is newest first. */
const SORT = { deadline: 1, newest: 2 } as const;
const PAGE_SIZE = 40;
const FULL_PAGES = 4;
/** As between order details. */
const GAP_MS = 400;
/** A 403 can be about this page alone. */
const TOO_MUCH: ReadonlySet<number> = new Set([418, 429]);
const VERIFY = 90309999;

type Kind = PlatformReturn['kind'];
const KIND: Partial<Record<number, Kind>> = { 2: 'return', 3: 'failed_delivery' };
const STAGE_PREFIX = 'return_status_text-v2-seller_request_status-seller_request_status_';
const STAGE: Partial<Record<string, ReturnStage>> = {
  validation: 'check',
  seller_review: 'review',
  return: 'coming',
  dispute: 'disputed',
  shopee_review: 'shopee',
  request_refunded: 'refunded',
  request_cancelled: 'withdrawn',
  request_period_ended: 'ended',
  request_rejected: 'rejected',
  dispute_rejected: 'lost',
  dispute_aprroved: 'won',
  dispute_approved: 'won',
  claim_under_review: 'claiming',
  claim_approved: 'claim_won',
  claim_rejected: 'claim_lost',
  compensation_credited: 'compensated',
};
const NOTHING_SENT = 0;
const DELIVERED = 4;
const PICK_UP_FAILED = 6;

export function returnListRequest(kind: Kind, sort: keyof typeof SORT, page: number): PageRequest {
  return {
    method: 'POST',
    path: PATH,
    body: { language: 'vi', platform_type: 'sc', flow_tab: 1, case_tab: TAB[kind], sorting_field: SORT[sort], is_reverse_sorting_order: false, page_number: page, page_size: PAGE_SIZE },
  };
}

const Logistics = z.object({ aggregated_logistics_status: z.number(), latest_logistics_status_update_time: z.number().nullish() }).nullish();
const Row = z.object({
  entity_type: z.number(),
  order_sn: z.string().min(1),
  return_id: z.number().nullish(),
  return_sn: z.string().nullish(),
  // A size that is no longer in the listing comes as an empty `model`.
  product_items: z.array(z.object({ amount: z.number().int(), returned_amount: z.number().int().nullish(), product: z.object({ name: z.string() }), model: z.object({ name: z.string().nullish() }).nullish() })),
  display_refund_amount: z.string(),
  display_compensation_amount: z.string().nullish(),
  request_solution_text: z.string().nullish(),
  request_reason_text: z.string().nullish(),
  forward_logistics_info: Logistics,
  reverse_logistics_info: Logistics,
  header: z.object({ status_text_key: z.string(), hint_text: z.string().nullish() }),
  seller_action_due_date: z.number().nullish(),
});
const ListSchema = z.object({ error: z.literal(0), data: z.object({ exceptional_case_list: z.array(Row).nullish() }) });

/** The answer isn't what ShopDesk knows. `fields`: where, never the values. */
export class ReturnFormatError extends Error {
  constructor(readonly fields: string[]) {
    super(`shopee returns: ${fields.join(', ')}`);
  }
}

/** "150000.00", in đồng. A dash: Shopee names no amount. */
const dong = (text: string | null | undefined): number | null => (text && /^\d+(\.\d+)?$/.test(text) ? Math.round(Number(text)) : null);
const at = (seconds: number | null | undefined): string | null => (seconds ? new Date(seconds * 1000).toISOString() : null);

/** Returns and failed deliveries. Orders cancelled before they left are on the same list, and not of interest here. */
export function toReturns(json: unknown): PlatformReturn[] {
  const parsed = ListSchema.safeParse(json);
  if (!parsed.success) throw new ReturnFormatError(parsed.error.issues.map((i) => i.path.join('.')));
  return (parsed.data.data.exceptional_case_list ?? []).flatMap((r): PlatformReturn[] => {
    const kind = KIND[r.entity_type];
    if (!kind) return [];
    const raw = r.header.status_text_key;
    const back = r.reverse_logistics_info?.aggregated_logistics_status ?? NOTHING_SENT;
    return [
      {
        key: `${kind}|${r.return_id || r.order_sn}`,
        kind,
        platformOrderId: r.order_sn,
        code: r.return_sn ?? '',
        stage: (raw.startsWith(STAGE_PREFIX) && STAGE[raw.slice(STAGE_PREFIX.length)]) || 'unknown',
        stageRaw: raw,
        hint: r.header.hint_text ?? '',
        reason: r.request_reason_text ?? '',
        solution: r.request_solution_text ?? '',
        refund: dong(r.display_refund_amount),
        compensation: dong(r.display_compensation_amount),
        delivered: r.forward_logistics_info?.aggregated_logistics_status === DELIVERED,
        goodsMoving: back !== NOTHING_SENT && back !== DELIVERED && back !== PICK_UP_FAILED,
        goodsBackAt: back === DELIVERED ? at(r.reverse_logistics_info!.latest_logistics_status_update_time) : null,
        replyBy: at(r.seller_action_due_date),
        items: r.product_items.map((i) => ({ name: i.product.name, variant: i.model?.name ?? '', quantity: i.amount, returned: i.returned_amount ?? i.amount })),
      },
    ];
  });
}

const Coded = z.object({ error: z.number() });

export interface ReturnReaderDeps {
  fetch: (req: PageRequest) => Promise<PageResponse>;
  sleep: (ms: number) => Promise<void>;
  log: (msg: string, details: Record<string, unknown>) => void;
}

/**
 * The returns that wait for the shop and the newest ones, or with `full` about four pages of each kind.
 * `complete`: every page answered. `refused`: Shopee doesn't want to be asked any more; `everywhere`: nor about anything else.
 */
export async function readReturns(o: { full: boolean }, d: ReturnReaderDeps): Promise<{ returns: PlatformReturn[]; complete: boolean; refused: boolean; everywhere: boolean }> {
  const found = new Map<string, PlatformReturn>();
  const out = (complete: boolean, refused = false, everywhere = false) => ({ returns: [...found.values()], complete, refused, everywhere });
  let first = true;
  for (const kind of ['return', 'failed_delivery'] as const) {
    for (const sort of ['deadline', 'newest'] as const) {
      const pages = o.full && sort === 'newest' ? FULL_PAGES : 1;
      for (let page = 1; page <= pages; page++) {
        if (!first) await d.sleep(GAP_MS);
        first = false;
        const r = await d.fetch(returnListRequest(kind, sort, page));
        if (r.redirect || r.status === 401) return out(false); // signed out: the session check says so
        const said = Coded.safeParse(r.json).data?.error;
        const everywhere = TOO_MUCH.has(r.status) || said === VERIFY;
        const refused = everywhere || r.status === 403;
        if (refused || r.status !== 200 || said !== 0) {
          d.log('shopee returns not read', { status: r.status, code: said ?? null });
          return out(false, refused, everywhere);
        }
        for (const x of toReturns(r.json)) found.set(x.key, x);
        const rows = (r.json as { data?: { exceptional_case_list?: unknown[] | null } }).data?.exceptional_case_list?.length ?? 0;
        if (rows < PAGE_SIZE) break;
      }
    }
  }
  return out(true);
}
