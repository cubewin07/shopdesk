import type { OrderItem, OrderStatus } from '../../../connectors/types';
import { vi } from '../../i18n/vi';

export const orderStatusLabel = vi.orderStatus;

const ALERT: OrderStatus[] = ['cancel_requested', 'return_refund'];
/** Statuses the owner must look at (the Phase 4 sensitivity gate escalates these). */
export const isAlertStatus = (s: OrderStatus): boolean => ALERT.includes(s);

export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency }).format(amount);
}

export function formatDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

export const itemLabel = (i: OrderItem): string => `${i.name}${i.variant ? ` (${i.variant})` : ''} ×${i.quantity}`;

const STATUS_CLASS: Record<OrderStatus, string> = {
  unpaid: 'bg-turmeric-tint text-turmeric',
  to_ship: 'bg-line-soft text-ink-soft',
  shipping: 'bg-jade-tint text-jade-deep',
  delivered: 'bg-line-soft text-quiet',
  completed: 'bg-line-soft text-quiet',
  cancelled: 'bg-paper text-muted',
  cancel_requested: 'bg-lacquer-tint text-lacquer',
  return_refund: 'bg-lacquer-tint text-lacquer',
  other: 'bg-paper text-muted',
};

/** Pill colours: lacquer for what the owner must look at, jade for on the way, turmeric for waiting on the buyer. */
export const statusClass = (s: OrderStatus): string => STATUS_CLASS[s];
