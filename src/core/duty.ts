import type { Shop } from './domain';
import type { EventBus } from './events';
import type { Settings } from './settings';

/** Who answers a shop's buyers: the MCP duty session or the built-in autopilot (spec §6.11). */
export type DutyHolder = 'mcp' | 'autopilot';

const key = (shopId: string) => `duty:${shopId}`;

/** The per-shop "who's on duty" lock: exactly one holder per shop, MCP unless the owner chose the autopilot. */
export class DutyRoster {
  constructor(
    private readonly settings: Settings,
    private readonly bus: EventBus,
  ) {}

  holder(shopId: string): DutyHolder {
    return this.settings.get(key(shopId)) === 'autopilot' ? 'autopilot' : 'mcp';
  }

  set(shopId: string, holder: DutyHolder): void {
    if (this.holder(shopId) === holder) return;
    this.settings.set(key(shopId), holder);
    this.bus.emit({ type: 'duty.changed', shopId, holder });
  }

  autopilotShops<S extends Pick<Shop, 'id'>>(shops: S[]): S[] {
    return shops.filter((s) => this.holder(s.id) === 'autopilot');
  }
}
