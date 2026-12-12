import { expect, test } from 'vitest';
import { AuditLog } from './audit';
import { openDb } from './store/db';

test('record then recent round-trips details through JSON, newest first', () => {
  const audit = new AuditLog(openDb(':memory:'));
  audit.record({ actor: 'operator', action: 'shop.add', shopId: 's1', details: { name: 'A' } });
  audit.record({ actor: 'system', action: 'shop.remove', shopId: 's1' });
  const [latest, older] = audit.recent(2);
  expect(latest).toMatchObject({ actor: 'system', action: 'shop.remove', shopId: 's1', details: null });
  expect(older).toMatchObject({ actor: 'operator', action: 'shop.add', details: { name: 'A' } });
  expect(typeof older!.ts).toBe('string');
});

test('entries about a shop are tagged with its platform', () => {
  const db = openDb(':memory:');
  const audit = new AuditLog(db, (shopId) => (shopId === 's1' ? 'tiktok' : null));
  audit.record({ actor: 'system', action: 'outbox.sent', shopId: 's1', details: { outboxId: 'o1' } });
  audit.record({ actor: 'system', action: 'outbox.sent', shopId: 's1' });
  audit.record({ actor: 'system', action: 'app.start' });
  expect(audit.recent(3).map((e) => e.details)).toEqual([null, { platform: 'tiktok' }, { outboxId: 'o1', platform: 'tiktok' }]);
});
