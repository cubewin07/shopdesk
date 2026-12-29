import type { OrderStatus } from '../../connectors/types';
import type { Platform } from '../domain';
import { normalizeVi } from '../policy/normalize';

/** Whole texts, without accents or capitals. Which are public and which assumed: docs/platforms/import-files.md. */
const EXACT = new Map<string, OrderStatus>(
  (
    [
      ['unpaid', ['chua thanh toan', 'cho thanh toan', 'unpaid', 'awaiting payment']],
      // Only what the platform itself calls so. "Pending" and "on hold" say no more than that it hasn't left yet.
      ['to_confirm', ['cho xac nhan']],
      ['to_ship', ['pending', 'on hold', 'tam giu', 'cho lay hang', 'cho giao hang', 'can gui', 'can van chuyen', 'cho van chuyen', 'cho gui hang', 'to ship', 'awaiting shipment', 'awaiting collection', 'packed', 'ready to ship', 'ready to ship pending', 'topack', 'toship', 'da dong goi', 'san sang giao']],
      ['shipping', ['dang giao', 'dang giao hang', 'dang van chuyen', 'da van chuyen', 'da gui', 'shipping', 'shipped', 'in transit', 'out for delivery']],
      ['delivered', ['da giao', 'da giao hang', 'da nhan duoc hang', 'to receive', 'delivered']],
      ['completed', ['hoan thanh', 'da hoan thanh', 'da hoan tat', 'completed', 'confirmed']],
      ['cancelled', ['da huy', 'huy', 'don huy', 'cancelled', 'canceled']],
      ['cancel_requested', ['yeu cau huy', 'cho huy', 'dang cho huy', 'cancellation requested', 'in cancel']],
      ['return_refund', ['tra hang/hoan tien', 'tra hang', 'hoan tien', 'da hoan tien', 'da tra hang', 'returned', 'refunded', 'return/refund', 'shipped back', 'shipped back success', 'package returned']],
    ] satisfies [OrderStatus, string[]][]
  ).flatMap(([status, texts]) => texts.map((t) => [t, status] as const)),
);
/** Statuses written as a sentence. */
const STARTS: [string, OrderStatus][] = [
  // "Người mua xác nhận đã nhận được hàng, nhưng vẫn có thể gửi yêu cầu Trả hàng/Hoàn tiền trước ngày …"
  ['nguoi mua xac nhan da nhan duoc hang', 'delivered'],
  ['da huy', 'cancelled'],
];

const keyOf = (text: string) => normalizeVi(text).replaceAll('_', ' ').trim();

/** Null: a text ShopDesk doesn't know. It is never guessed from words inside it. */
export function orderStatusOf(text: string, platform: Platform | null): OrderStatus | null {
  const key = keyOf(text);
  // On Shopee this is also the tab unpaid orders are in, and those must never count as sales.
  if (platform === 'shopee' && key === 'cho xac nhan') return 'unpaid';
  return EXACT.get(key) ?? STARTS.find(([s]) => key.startsWith(s))?.[1] ?? null;
}

/** What the column about cancelling and returning says: a return that went through, nothing of the kind, or something unknown (null). */
export function returnOf(text: string): 'returned' | 'no' | null {
  const key = keyOf(text);
  if (key === '' || /^(cancel|canceled|cancelled|huy|da huy)$/.test(key)) return 'no';
  if (/(tu choi|bi huy|da huy|huy yeu cau|rejected|declined|cancel)/.test(key)) return 'no';
  if (/^(return\/refund|return|refund|returned|refunded|return and refund|refund only|tra hang\/hoan tien|tra hang|hoan tien|chi hoan tien|da hoan tien|da tra hang)$/.test(key)) return 'returned';
  if (/(da chap thuan|da duoc chap thuan|chap nhan|hoan tien thanh cong|approved|accepted|completed)/.test(key)) return 'returned';
  return null;
}

/** How far along an order is, for one whose lines are at different points: it is as far as its slowest line. */
const PROGRESS: OrderStatus[] = ['unpaid', 'cancel_requested', 'to_confirm', 'to_ship', 'other', 'shipping', 'delivered', 'completed'];
export const slowest = (statuses: readonly OrderStatus[]): OrderStatus => PROGRESS.find((p) => statuses.includes(p)) ?? statuses[0] ?? 'other';
