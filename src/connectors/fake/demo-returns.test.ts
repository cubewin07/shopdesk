import { expect, test } from 'vitest';
import { FakeConnector } from './fake-connector';

test('returns and payments only when asked for, and every payment adds up', async () => {
  const plain = new FakeConnector({ demoOrders: true });
  const demo = new FakeConnector({ demoOrders: true, demoReturns: true });
  const ctx = { shopId: 'demo', emit: () => undefined } as unknown as Parameters<FakeConnector['attach']>[0];
  await plain.attach(ctx);
  await demo.attach(ctx);
  expect(plain.listReturns).toBeUndefined();
  const { returns } = await demo.listReturns!({ full: true });
  expect(new Set(returns.map((r) => r.stage))).toEqual(new Set(['review', 'check', 'refunded', 'disputed', 'coming']));
  const orders = await demo.listOrders({});
  const reads = await demo.readSettlements!(orders.map((o) => o.platformOrderId));
  for (const l of reads.flatMap((r) => r.lines ?? [])) expect((l.gross ?? 0) - l.refund! - l.commission! - l.paymentFee! - l.affiliate! - l.otherFee!).toBe(l.net);
  expect(reads.filter((r) => r.lines!.length === 2).length).toBe(5);
});
