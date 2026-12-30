import { expect, test } from 'vitest';
import income from '../../../test/fixtures/shopee/order-income.json';
import { readIncomes } from './income-reader';
import type { PageRequest, PageResponse } from './page-api';

const ok = (json: unknown): PageResponse => ({ status: 200, redirected: false, finalUrl: '', json });
const status = (n: number): PageResponse => ({ status: n, redirected: false, finalUrl: '', json: null });
const incomeOf = (code: string, released = true) => {
  const d = structuredClone(income);
  d.data.order_info.order_sn = code;
  if (!released) {
    d.data.order_info.released_time = 0;
    d.data.adjustment_info.components = [];
  }
  return ok(d);
};
const codeOf = (r: PageRequest) => (r.body as { order_sn: string }).order_sn;

async function read(codes: string[], answer: (code: string) => PageResponse) {
  const asked: string[] = [];
  const waits: number[] = [];
  const logs: [string, Record<string, unknown>][] = [];
  const out = await readIncomes(codes, { fetch: async (r) => (asked.push(codeOf(r)), answer(codeOf(r))), sleep: async (ms) => void waits.push(ms), log: (m, d) => logs.push([m, d]) });
  return { ...out, asked, waits, logs };
}

test('asks one order after the other, with a pause between', async () => {
  const r = await read(['A', 'B'], (c) => incomeOf(c, c === 'A'));
  expect(r.reads.map((x) => [x.platformOrderId, x.lines?.length])).toEqual([['A', 2], ['B', 0]]);
  expect(r.reads.map((x) => x.sourceId)).toEqual(['900000000000001', '900000000000001']);
  expect(r).toMatchObject({ refused: false, waits: [400], logs: [] });
});

test.each([403, 418, 429])('a refusal (%i) ends it and keeps what came', async (n) => {
  const r = await read(['A', 'B', 'C'], (c) => (c === 'B' ? status(n) : incomeOf(c)));
  expect(r.asked).toEqual(['A', 'B']);
  expect(r.reads).toHaveLength(1);
  expect(r.refused).toBe(true);
});

test('so does a request for a verification', async () => {
  const r = await read(['A', 'B'], () => ok({ code: 90309999, data: null }));
  expect(r).toMatchObject({ asked: ['A'], reads: [], refused: true });
});

test('signed out ends it, but is no refusal', async () => {
  const r = await read(['A', 'B'], (c) => (c === 'A' ? incomeOf(c) : { ...status(0), redirect: true }));
  expect(r).toMatchObject({ refused: false });
  expect(r.reads).toHaveLength(1);
});

test('one odd order is remembered as unreadable, by field name, and the next is read', async () => {
  const r = await read(['A', 'B', 'C'], (c) => (c === 'A' ? ok({ code: 0, data: { order_info: { order_id: 1, order_sn: 'A' } } }) : c === 'B' ? ok({ code: 30000 }) : incomeOf(c)));
  expect(r.reads.map((x) => x.lines?.length ?? null)).toEqual([null, null, 2]);
  expect(r.logs).toEqual([
    ['shopee order income not readable', { fields: ['data.seller_income_breakdown'] }],
    ['shopee order income not read', { status: 200, code: 30000 }],
  ]);
});

test("another order's answer is never taken for this one's", async () => {
  expect((await read(['A'], () => incomeOf('B'))).reads).toEqual([{ platformOrderId: 'A', lines: null }]);
});

test('an outage says nothing about the orders; three failures in a row end it', async () => {
  const r = await read(['A', 'B', 'C', 'D'], () => status(500));
  expect(r).toMatchObject({ asked: ['A', 'B', 'C'], reads: [], refused: false });
});

test("lines ShopDesk doesn't know are logged by name, once", async () => {
  const r = await read(['A', 'B'], (c) => {
    const a = incomeOf(c);
    (a.json as typeof income).data.seller_income_breakdown.breakdown[4]!.sub_breakdown![0]!.field_name = 'NEW_TAX';
    return a;
  });
  expect(r.logs).toEqual([['shopee order income has unknown lines', { names: ['NEW_TAX'] }]]);
});
