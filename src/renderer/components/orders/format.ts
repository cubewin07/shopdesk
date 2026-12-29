import type { OrderItem, OrderStatus } from '../../../connectors/types';
import type { Platform } from '../../../core/domain';
import { vi } from '../../i18n/vi';
import { dayLabel } from '../inbox/time';

export const ORDER_STATUSES = Object.keys(vi.orderStatus) as OrderStatus[];

const PLATFORM_STATUS: Partial<Record<Platform, Partial<Record<OrderStatus, string>>>> = vi.orders.platformStatus;

/** Per-platform order status wording, falling back to the shared Vietnamese status label. */
export function orderStatusLabel(platform: Platform, status: OrderStatus): string {
  return PLATFORM_STATUS[platform]?.[status] ?? vi.orderStatus[status];
}

const ALERT: OrderStatus[] = ['cancel_requested', 'return_refund'];
/** Statuses the owner must look at (the Phase 4 sensitivity gate escalates these). */
export const isAlertStatus = (s: OrderStatus): boolean => ALERT.includes(s);

export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount);
}

export function formatDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

/** "Hôm nay, 07:40", "20/12, 10:04", or the full date once the year differs. Show `formatDateTime` in a tooltip next to it. */
export function formatWhen(iso: string, now = Date.now()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (d.getFullYear() !== new Date(now).getFullYear()) return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return `${dayLabel(iso, now)}, ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
}

export const itemLabel = (i: OrderItem): string => i.unnamed ? i.name : `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.quantity}`;

const STATUS_CLASS: Record<OrderStatus, string> = {
  unpaid: 'bg-turmeric-tint text-turmeric',
  to_confirm: 'bg-turmeric-tint text-turmeric',
  to_ship: 'bg-line-soft text-ink-soft',
  shipping: 'bg-cobalt-tint text-cobalt',
  delivered: 'bg-line-soft text-quiet',
  completed: 'bg-line-soft text-quiet',
  cancelled: 'bg-paper text-muted',
  cancel_requested: 'bg-lacquer-tint text-lacquer',
  return_refund: 'bg-lacquer-tint text-lacquer',
  other: 'bg-paper text-muted',
};

/** Pill colours: lacquer for what the owner must look at, jade for on the way, turmeric for what has yet to be paid or confirmed. */
export const statusClass = (s: OrderStatus): string => STATUS_CLASS[s];
