import { AuditLog } from '../audit';
import type { OnlinePlatform } from '../domain';
import { EventBus, type AppEvent } from '../events';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Importer } from './importer';
import type { ImportOptions } from './types';

/** An empty store with one shop, and files written as text. Every order, name and id in these tests is invented. */
export function importFixture(platform: OnlinePlatform = 'shopee', now = '2026-12-29T03:00:00Z') {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const audit = new AuditLog(db);
  const shop = new ShopsRepo(db).create({ platform, displayName: 'Bếp Nhà A' });
  const events: AppEvent[] = [];
  bus.onAny((e) => events.push(e));
  const importer = new Importer({ db, bus, audit, now: () => Date.parse(now) });
  const open = (csv: string, madeAt = now, name = 'thu.csv'): string => {
    const f = importer.open(new TextEncoder().encode(csv), name, Date.parse(madeAt));
    if (!f.ok) throw new Error(f.problem);
    return f.id;
  };
  return {
    db,
    audit,
    shop,
    events,
    importer,
    open,
    preview: (csv: string, o: ImportOptions, madeAt?: string) => importer.preview(open(csv, madeAt), { shopId: shop.id, ...o }),
    run: (csv: string, o: ImportOptions, madeAt?: string) => importer.run(open(csv, madeAt), { shopId: shop.id, ...o }),
  };
}
