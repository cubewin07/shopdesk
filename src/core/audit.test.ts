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
