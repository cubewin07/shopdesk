import type { EventBus } from './events';
import type { Database } from './store/db';

const PAUSED = 'claude.paused';

/** Small key/value app settings, plus the global "Tạm dừng Claude" switch (spec §6.4 kill switches). */
export class Settings {
  constructor(
    private readonly db: Database,
    private readonly bus: EventBus,
  ) {}

  get(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  set(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  isPaused(): boolean {
    return this.get(PAUSED) === '1';
  }

  setPaused(paused: boolean): void {
    this.set(PAUSED, paused ? '1' : '0');
    this.bus.emit({ type: 'claude.paused', paused });
  }
}
