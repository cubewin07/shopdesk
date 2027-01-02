import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus, type AppEvent } from '../core/events';
import type { AlertMessage } from '../core/owner-alerts/types';
import type { OverviewReport } from '../core/stats/overview';
import { dayFigures, macNotifications } from './owner-alerts';

const message: AlertMessage = { kind: 'draft', title: 'Shop Thử: tin cần duyệt', body: 'Claude đã soạn câu trả lời cho Lan.', open: { to: 'conversation', conversationId: 'c1' } };

describe('macNotifications', () => {
  let made: { text: { title: string; body: string }; fire: (event: string) => void; show: ReturnType<typeof vi.fn> }[];
  let events: AppEvent[];
  let steps: string[];
  let errors: unknown[];
  let show: (m: AlertMessage) => void;

  beforeEach(() => {
    made = [];
    events = [];
    steps = [];
    errors = [];
    const bus = new EventBus();
    bus.onAny((e) => (events.push(e), steps.push(e.type)));
    show = macNotifications({
      bus,
      create: (text) => {
        const on = new Map<string, () => void>();
        const n = { text, fire: (event: string) => on.get(event)?.(), show: vi.fn() };
        made.push(n);
        return { on: (event, fn) => on.set(event, fn), show: n.show };
      },
      bringForward: () => steps.push('forward'),
      onError: (e) => errors.push(e),
    });
  });

  it('shows title and body', () => {
    show(message);
    expect(made.map((n) => n.text)).toEqual([{ title: message.title, body: message.body }]);
    expect(made[0]!.show).toHaveBeenCalledOnce();
  });

  it('a click brings ShopDesk forward, then opens what it is about', () => {
    show(message);
    expect(events).toEqual([]);
    made[0]!.fire('click');
    expect(steps).toEqual(['forward', 'alert.open']);
    expect(events).toEqual([{ type: 'alert.open', target: message.open }]);
  });

  it('reports a notification macOS refused', () => {
    show(message);
    made[0]!.fire('failed');
    expect(errors).toHaveLength(1);
  });
});

describe('dayFigures', () => {
  const report = (over: object) => ({ report: () => ({ totals: { revenue: 500_000, orders: 4, cancelled: 1 }, todo: { toShip: 7, toConfirm: 2, cancelRequested: 1 }, shops: [{ source: 'orders' }], readUntil: null, completeFrom: null, ...over }) as unknown as OverviewReport });

  it('are Tổng quan’s', () => {
    expect(dayFigures(report({}))).toEqual({ toShip: 7, toConfirm: 2, cancelRequested: 1, sales: { revenue: 500_000, orders: 4, cancelled: 1, partial: false } });
    expect(dayFigures(report({ readUntil: '2027-01-05T03:00:00.000Z' })).sales?.partial).toBe(true);
  });

  it('say so when no shop’s orders are read', () => {
    expect(dayFigures(report({ shops: [{ source: 'counts' }] })).sales).toBeNull();
  });
});
