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

export const statusClass = (s: OrderStatus): string => (isAlertStatus(s) ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-700');
