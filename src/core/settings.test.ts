import { describe, expect, test } from 'vitest';
import { EventBus, type AppEvent } from './events';
import { Settings } from './settings';
import { openDb } from './store/db';

describe('Settings', () => {
  test('pause flag persists and emits claude.paused', () => {
    const db = openDb(':memory:');
    const bus = new EventBus();
    const seen: AppEvent[] = [];
    bus.on('claude.paused', (e) => seen.push(e));
    const s = new Settings(db, bus);
    expect(s.isPaused()).toBe(false);
    s.setPaused(true);
    expect(new Settings(db, bus).isPaused()).toBe(true);
    expect(seen).toEqual([{ type: 'claude.paused', paused: true }]);
  });

  test('get and set strings', () => {
    const s = new Settings(openDb(':memory:'), new EventBus());
    expect(s.get('mcp.port')).toBeNull();
    s.set('mcp.port', '47400');
    s.set('mcp.port', '47401');
    expect(s.get('mcp.port')).toBe('47401');
  });
});
