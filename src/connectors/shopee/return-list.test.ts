import { describe, expect, test } from 'vitest';
import list from '../../../test/fixtures/shopee/return-list.json';
import type { PageRequest, PageResponse } from './page-api';
import { readReturns, ReturnFormatError, returnListRequest, toReturns } from './return-list';

type Row = (typeof list)['data']['exceptional_case_list'][number];
const withRow = (change: (r: Row) => void): unknown => {
  const d = structuredClone(list);
  change(d.data.exceptional_case_list[0]!);
  return d;
};
const first = (json: unknown) => toReturns(json)[0]!;
const stageKey = (s: string) => `return_status_text-v2-seller_request_status-seller_request_status_${s}`;

describe("Shopee's return list", () => {
  test('a return the shop has to check', () => {
    expect(first(list)).toEqual({
      key: 'return|900000000000101',
      kind: 'return',
      platformOrderId: '261220FAKE0001',
      code: '261225FAKERET01',
      stage: 'check',
      stageRaw: stageKey('validation'),
      hint: 'Vui lòng phản hồi trước 01-01-2027.',
      reason: 'Lý do thử',
      solution: 'Trả hàng & Hoàn tiền',
      refund: 150_000,
      compensation: null,
      delivered: true,
      goodsMoving: false,
      goodsBackAt: '2026-12-30T03:06:40.000Z',
      replyBy: '2027-01-01T03:06:40.000Z',
      items: [{ name: 'Nồi thử', variant: '20cm', quantity: 1, returned: 1 }],
    });
  });

  test('a return of some of the pieces says how many of each', () => {
    expect(toReturns(list)[1]!.items.map((i) => [i.quantity, i.returned])).toEqual([[3, 1], [1, 0]]);
  });

  test('a size that has left the listing has no name: the return is read without it', () => {
    const nameless = withRow((r) => ((r.product_items[0] as { model: unknown }).model = {}));
    expect(first(nameless).items).toEqual([{ name: 'Nồi thử', variant: '', quantity: 1, returned: 1 }]);
    expect(toReturns(nameless)).toHaveLength(toReturns(list).length);
  });

  test('a failed delivery has no number of its own, and its goods are not back yet', () => {
    expect(toReturns(list)[2]).toMatchObject({ key: 'failed_delivery|261215FAKE0003', kind: 'failed_delivery', code: '', delivered: false, goodsBackAt: null, replyBy: null, refund: 0 });
  });

  test.each([
    ['validation', 'check'],
    ['seller_review', 'review'],
    ['return', 'coming'],
    ['dispute', 'disputed'],
    ['shopee_review', 'shopee'],
    ['request_refunded', 'refunded'],
    ['request_cancelled', 'withdrawn'],
    ['request_period_ended', 'ended'],
    ['request_rejected', 'rejected'],
    ['dispute_rejected', 'lost'],
    ['dispute_aprroved', 'won'], // Shopee's own spelling
    ['dispute_approved', 'won'],
    ['claim_under_review', 'claiming'],
    ['claim_approved', 'claim_won'],
    ['claim_rejected', 'claim_lost'],
    ['compensation_credited', 'compensated'],
    ['something_new', 'unknown'],
  ])('%s is %s', (raw, stage) => {
    expect(first(withRow((r) => (r.header.status_text_key = stageKey(raw))))).toMatchObject({ stage, stageRaw: stageKey(raw) });
  });

  test('a compensation in đồng; a dash is none', () => {
    expect(first(withRow((r) => (r.display_compensation_amount = '90000.00'))).compensation).toBe(90_000);
  });

  test.each([[0, false], [1, true], [4, false], [6, false]])('goods with the carrier (%i): on their way back is %s', (status, moving) => {
    expect(first(withRow((r) => (r.reverse_logistics_info.aggregated_logistics_status = status))).goodsMoving).toBe(moving);
  });

  test('an amount it cannot read is unknown, not 0', () => {
    expect(first(withRow((r) => (r.display_refund_amount = '-'))).refund).toBeNull();
  });

  test('orders cancelled before shipping are left out', () => {
    expect(toReturns(withRow((r) => (r.entity_type = 1)))).toHaveLength(2);
  });

  test('another format is an error that names fields, never values', () => {
    const broken = withRow((r) => ((r as { order_sn: unknown }).order_sn = 7));
    expect(() => toReturns(broken)).toThrow(ReturnFormatError);
    try {
      toReturns(broken);
    } catch (e) {
      expect((e as ReturnFormatError).fields).toEqual(['data.exceptional_case_list.0.order_sn']);
    }
  });
});

const ok = (json: unknown): PageResponse => ({ status: 200, redirected: false, finalUrl: '', json });
const page = (rows: Row[], more = false) => ok({ error: 0, data: { exceptional_case_list: rows, total: more ? 999 : rows.length } });
const rowOf = (n: number): Row => ({ ...list.data.exceptional_case_list[0]!, return_id: n });

async function read(full: boolean, answer: (r: PageRequest) => PageResponse) {
  const asked: [number, number, number][] = [];
  const waits: number[] = [];
  const logs: unknown[] = [];
  const out = await readReturns({ full }, {
    fetch: async (r) => {
      const b = r.body as { case_tab: number; sorting_field: number; page_number: number };
      asked.push([b.case_tab, b.sorting_field, b.page_number]);
      return answer(r);
    },
    sleep: async (ms) => void waits.push(ms),
    log: (m, d) => logs.push([m, d]),
  });
  return { ...out, asked, waits, logs };
}

describe('reading it', () => {
  test('asks for 40 rows of one kind of case', () => {
    expect(returnListRequest('return', 'newest', 2)).toEqual({
      method: 'POST',
      path: '/api/v4/seller_center/return/return_list/get_exceptional_case_list',
      body: { language: 'vi', platform_type: 'sc', flow_tab: 1, case_tab: 1, sorting_field: 2, is_reverse_sorting_order: false, page_number: 2, page_size: 40 },
    });
  });

  test('those with a deadline and the newest, of returns and failed deliveries, each once', async () => {
    const r = await read(false, () => page([rowOf(5)]));
    expect(r.asked).toEqual([[1, 1, 1], [1, 2, 1], [3, 1, 1], [3, 2, 1]]);
    expect(r.waits).toEqual([400, 400, 400]);
    expect(r.returns).toHaveLength(1);
    expect(r).toMatchObject({ complete: true, refused: false });
  });

  test('a full read goes on while pages are full, at most four', async () => {
    const full = Array.from({ length: 40 }, (_, i) => rowOf(i + 1));
    const r = await read(true, (q) => ((q.body as { case_tab: number }).case_tab === 1 ? page(full, true) : page([])));
    expect(r.asked).toEqual([[1, 1, 1], [1, 2, 1], [1, 2, 2], [1, 2, 3], [1, 2, 4], [3, 1, 1], [3, 2, 1]]);
  });

  test.each([403, 418, 429])('a refusal (%i) ends it and says so', async (status) => {
    const r = await read(true, () => ({ status, redirected: false, finalUrl: '', json: null }));
    expect(r).toMatchObject({ refused: true, complete: false, returns: [] });
    expect(r.asked).toHaveLength(1);
  });

  test('so does a request for a verification', async () => {
    expect(await read(true, () => ok({ error: 90309999 }))).toMatchObject({ refused: true, complete: false });
  });

  test('signed out ends it, but is no refusal', async () => {
    expect(await read(true, () => ({ status: 0, redirected: true, redirect: true, finalUrl: '', json: null }))).toMatchObject({ refused: false, complete: false });
  });

  test("an error of Shopee's ends it: what came is kept, but the read isn't complete", async () => {
    let n = 0;
    const r = await read(false, () => (n++ === 0 ? page([rowOf(5)]) : ok({ error: 10002, data: null })));
    expect(r).toMatchObject({ refused: false, complete: false });
    expect(r.returns).toHaveLength(1);
  });
});
