import { describe, expect, test } from 'vitest';
import { DutyRoster } from './duty';
import { EventBus, type AppEvent } from './events';
import { Settings } from './settings';
import { openDb } from './store/db';

const setup = () => {
  const bus = new EventBus();
  const seen: AppEvent[] = [];
  bus.on('duty.changed', (e) => seen.push(e));
  const settings = new Settings(openDb(':memory:'), bus);
  return { settings, seen, roster: new DutyRoster(settings, bus) };
};

describe('DutyRoster', () => {
  test('defaults to mcp', () => {
    expect(setup().roster.holder('s1')).toBe('mcp');
  });

  test('set persists and emits duty.changed once', () => {
    const { roster, settings, seen } = setup();
    roster.set('s1', 'autopilot');
    roster.set('s1', 'autopilot');
    expect(new DutyRoster(settings, new EventBus()).holder('s1')).toBe('autopilot');
    expect(seen).toEqual([{ type: 'duty.changed', shopId: 's1', holder: 'autopilot' }]);
  });

  test('unknown stored value reads as mcp', () => {
    const { roster, settings } = setup();
    settings.set('duty:s1', 'robot');
    expect(roster.holder('s1')).toBe('mcp');
  });

  test('autopilotShops filters shops held by the autopilot', () => {
    const { roster } = setup();
    roster.set('b', 'autopilot');
    expect(roster.autopilotShops([{ id: 'a' }, { id: 'b' }] as never).map((s: { id: string }) => s.id)).toEqual(['b']);
  });
});
