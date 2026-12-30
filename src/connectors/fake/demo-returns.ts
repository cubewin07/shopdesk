import { readKey } from '../../core/finance/settlement-reads';
import type { SettlementRead } from '../../core/finance/settlement-reads';
import type { Charge, SettlementInput } from '../../core/finance/types';
import type { Order, PlatformReturn } from '../types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** What became of the newest finished orders, one each, in this order. The others were paid and stayed paid. */
const CASES = ['answer_now', 'check_soon', 'not_received', 'kept_affiliate', 'kept_other', 'no_goods', 'later_charge', 'fine', 'disputed', 'on_the_way'] as const;
type Case = (typeof CASES)[number];

const REASON: Partial<Record<Case, string>> = { answer_now: 'Hàng bị trầy xước', check_soon: 'Khác với mô tả', no_goods: 'Chưa nhận được hàng', disputed: 'Thiếu phụ kiện' };

/** Invented returns and payments over invented orders, for demos and tests of Theo dõi đơn (SHOPDESK_DEMO_RETURNS=1). */
export class DemoReturns {
  private readonly cases: Map<string, Case>;
  private readonly orders: Map<string, Order>;

  constructor(
    orders: readonly Order[],
    private readonly now = Date.now(),
  ) {
    const finished = orders.filter((o) => o.status === 'completed' && Date.parse(o.createdAt) < now - 6 * DAY).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
    this.cases = new Map(CASES.flatMap((c, i) => (finished[i] ? [[finished[i].platformOrderId, c] as const] : [])));
    this.orders = new Map(orders.map((o) => [o.platformOrderId, o]));
  }

  list(): PlatformReturn[] {
    return [...this.cases].flatMap(([id, c]) => (c === 'later_charge' ? [] : [this.oneReturn(this.orders.get(id)!, c)]));
  }

  payments(ids: readonly string[]): SettlementRead[] {
    return ids.map((platformOrderId) => ({ platformOrderId, lines: this.lines(this.orders.get(platformOrderId)) }));
  }

  private oneReturn(o: Order, c: Case): PlatformReturn {
    const at = (ms: number) => new Date(this.now + ms).toISOString();
    const stage = { answer_now: 'review', check_soon: 'check', not_received: 'check', disputed: 'disputed', on_the_way: 'coming' } as const;
    const backAt: Partial<Record<Case, number>> = { check_soon: -10 * HOUR, not_received: -3 * DAY, kept_affiliate: -2 * DAY, kept_other: -4 * DAY, fine: -2 * DAY, disputed: -2 * DAY };
    const replyIn: Partial<Record<Case, number>> = { answer_now: 2.6 * HOUR, check_soon: 20.5 * HOUR };
    return {
      key: `return|${o.platformOrderId}`,
      kind: 'return',
      platformOrderId: o.platformOrderId,
      code: `TH${o.platformOrderId}`,
      stage: c in stage ? stage[c as keyof typeof stage] : 'refunded',
      stageRaw: c,
      hint: '',
      reason: REASON[c] ?? 'Hàng lỗi, không hoạt động',
      solution: '',
      refund: o.total,
      compensation: null,
      delivered: true,
      goodsMoving: c === 'answer_now' || c === 'on_the_way',
      goodsBackAt: backAt[c] === undefined ? null : at(backAt[c]),
      replyBy: replyIn[c] === undefined ? null : at(replyIn[c]),
      items: o.items.map((i) => ({ name: i.name, variant: i.variant ?? '', quantity: i.quantity, returned: i.quantity })),
    };
  }

  private lines(o: Order | undefined): SettlementInput[] {
    if (!o || o.status !== 'completed' || Date.parse(o.createdAt) > this.now - 6 * DAY) return [];
    const c = this.cases.get(o.platformOrderId);
    const sale: Charge = { part: 'gross', name: 'PRODUCT_PRICE', label: 'Giá sản phẩm', amount: o.total };
    const fees: Charge[] = [
      { part: 'commission', name: 'COMMISSION_FEE', label: 'Phí cố định', amount: 0 - Math.round(o.total * 0.1) },
      { part: 'paymentFee', name: 'TRANSACTION_FEE', label: 'Phí thanh toán', amount: 0 - Math.round(o.total * 0.05) },
    ];
    const affiliate: Charge = { part: 'affiliate', name: 'AMS_COMMISSION_FEE', label: 'Phí hoa hồng tiếp thị liên kết', amount: 0 - Math.round(o.total * 0.08) };
    const cover: Charge = { part: 'otherFee', name: 'SELLER_PROTECTION_FEE', label: 'Phí dịch vụ PiShip', amount: -1_500 };
    const charges = [sale, ...fees, ...(c === 'kept_affiliate' ? [affiliate] : []), cover];
    const paid = this.line(o, charges, Date.parse(o.createdAt) + 5 * DAY);
    const back = (extra: Charge[] = []) => this.line(o, [{ part: 'refund', name: 'REFUND_AMOUNT', label: 'Số tiền hoàn lại', amount: -o.total }, ...fees.map((f) => ({ ...f, amount: -f.amount })), ...extra], this.now - DAY, '1|0');
    if (c === 'kept_affiliate' || c === 'fine' || c === 'no_goods') return [paid, back()];
    if (c === 'kept_other') return [paid, back([{ part: 'otherFee', name: 'ADJUSTMENT', label: 'Chương trình quảng bá', amount: -32_000 }])];
    if (c === 'later_charge') return [paid, this.line(o, [{ part: 'otherFee', name: 'ADJUSTMENT', label: 'Điều chỉnh phí vận chuyển', amount: -18_000 }], this.now - DAY, '1|0')];
    return [paid];
  }

  private line(o: Order, charges: Charge[], settledAt: number, change?: string): SettlementInput {
    const taken = (part: Charge['part']) => 0 - charges.filter((x) => x.part === part).reduce((n, x) => n + x.amount, 0);
    return {
      platformOrderId: o.platformOrderId,
      naturalKey: readKey(o.platformOrderId, change),
      settledAt: new Date(settledAt).toISOString(),
      ...(change ? {} : { gross: o.total }),
      refund: taken('refund'),
      commission: taken('commission'),
      paymentFee: taken('paymentFee'),
      affiliate: taken('affiliate'),
      otherFee: taken('otherFee'),
      shippingFee: 0,
      returnCost: 0,
      tax: 0,
      net: charges.reduce((n, x) => n + x.amount, 0),
      charges,
    };
  }
}
