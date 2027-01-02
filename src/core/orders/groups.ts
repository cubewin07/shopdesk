import type { OrderStatus } from '../../connectors/types';

/** The six states the owner works with (overview-money design §6). Delivered and completed share one. */
export const MAIN_GROUPS = ['to_confirm', 'to_ship', 'shipping', 'done', 'cancelled', 'return_refund'] as const;
/** Orders outside those six, shown only when there are some. */
export const EXTRA_GROUPS = ['unpaid', 'cancel_requested', 'other'] as const;
export type OrderGroup = (typeof MAIN_GROUPS)[number] | (typeof EXTRA_GROUPS)[number];

export const statusesOf = (g: OrderGroup): OrderStatus[] => (g === 'done' ? ['delivered', 'completed'] : [g]);
export const groupOf = (s: OrderStatus): OrderGroup => (s === 'delivered' || s === 'completed' ? 'done' : s);

/** Not finished: their money is still to come, or may go back. What finished orders sold is Tổng quan's to say, by its own rules. */
export const OPEN_GROUPS: ReadonlySet<OrderGroup> = new Set<OrderGroup>(['unpaid', 'to_confirm', 'to_ship', 'cancel_requested', 'shipping', 'return_refund']);

/** The way an order goes, for sorting by status. */
export const STATUS_ORDER: readonly OrderStatus[] = ['unpaid', 'to_confirm', 'to_ship', 'cancel_requested', 'shipping', 'delivered', 'completed', 'return_refund', 'cancelled', 'other'];
