import { expect, test } from 'vitest';
import { TelegramNotifier } from './notifier';
import { telegramFixture } from './test-helpers';

async function setup() {
  const t = telegramFixture();
  await t.pair('42');
  await t.pair('43');
  const notifier = new TelegramNotifier({
    bot: t.bot,
    bus: t.bus,
    escalations: t.escalations,
    store: t.store,
    settings: t.settings,
    port: t.port,
    shops: t.repo,
    inbox: t.inbox,
    duty: () => t.duty,
    roster: t.roster,
    log: () => {},
    now: () => t.clock.now,
  });
  notifier.start();
  const before = t.port.sent.length;
  const alerts = () => t.port.sent.slice(before).map((m) => `${m.chatId}:${m.text}`);
  return { ...t, notifier, alerts };
}

test('a login alert goes to every paired chat, at most once per 15 minutes', async () => {
  const t = await setup();
  t.bus.emit({ type: 'session.changed', shopId: t.shop.id, state: 'logged_out' });
  await t.notifier.idle();
  expect(t.alerts()).toEqual(['42:🔐 Shop Hà cần đăng nhập lại — mở ShopDesk và đăng nhập', '43:🔐 Shop Hà cần đăng nhập lại — mở ShopDesk và đăng nhập']);
  t.advance(5);
  t.bus.emit({ type: 'session.changed', shopId: t.shop.id, state: 'logged_out' });
  await t.notifier.idle();
  expect(t.alerts()).toHaveLength(2);
  t.advance(11);
  t.bus.emit({ type: 'session.changed', shopId: t.shop.id, state: 'verification_required' });
  await t.notifier.idle();
  expect(t.alerts()).toHaveLength(4);
  expect(t.alerts().at(-1)).toContain('cần xác minh');
  t.bus.emit({ type: 'session.changed', shopId: t.shop.id, state: 'ok' });
  await t.notifier.idle();
  expect(t.alerts()).toHaveLength(4);
});

test('connector errors and failed sends alert with names', async () => {
  const t = await setup();
  t.bus.emit({ type: 'connector.error', shopId: t.shop.id, error: 'bad payload' });
  const b = t.buyer('hi');
  t.bus.emit({ type: 'outbox.failed', shopId: t.shop.id, conversationId: b.conversationId, outboxId: 'o1', reason: 'timeout' });
  await t.notifier.idle();
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toEqual(['42:⚠️ Shop Hà đang lỗi kết nối', '42:❗ Gửi tin cho Khách Hà (Shop Hà) thất bại']);
});

test('duty watchdog: silent until Claude has been on duty, alerts once, then says it is back', async () => {
  const t = await setup();
  await t.notifier.tick();
  t.advance(60);
  await t.notifier.tick();
  expect(t.alerts()).toEqual([]);

  t.duty.lastActivityAt = t.clock.now.toISOString();
  t.advance(9);
  await t.notifier.tick();
  expect(t.alerts()).toEqual([]);
  t.advance(2);
  await t.notifier.tick();
  expect(t.alerts().at(-1)).toContain('😴 Claude đã ngừng trực hơn 10 phút');
  expect(t.alerts().at(-1)).toContain('/mcp__shopdesk__on_duty');
  const count = t.alerts().length;
  t.advance(9);
  await t.notifier.tick();
  expect(t.alerts()).toHaveLength(count);

  t.duty.onDuty = true;
  t.duty.lastActivityAt = t.clock.now.toISOString();
  await t.notifier.tick();
  expect(t.alerts().at(-1)).toContain('✅ Claude đã trực lại');
});

test('no duty alert while paused', async () => {
  const t = await setup();
  t.settings.setPaused(true);
  t.duty.lastActivityAt = t.clock.now.toISOString();
  t.advance(30);
  await t.notifier.tick();
  expect(t.alerts()).toEqual([]);
});

test('host sleep and network alerts', async () => {
  const t = await setup();
  await t.notifier.host('suspending');
  await t.notifier.host('online_again', new Date(2026, 11, 5, 9, 5).toISOString());
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toEqual(['42:💤 Máy chủ sắp ngủ — tin nhắn sẽ không được trả lời', '42:📶 Máy chủ có mạng lại (mất mạng từ 09:05)']);
});

test('alerts never reach an unpaired chat', async () => {
  const t = await setup();
  t.bus.emit({ type: 'connector.error', shopId: t.shop.id, error: 'x' });
  await t.notifier.idle();
  expect(t.port.sent.some((m) => m.chatId === '99')).toBe(false);
});

test('autopilot.alert is sent once per kind per 15 min', async () => {
  const t = await setup();
  t.bus.emit({ type: 'autopilot.alert', kind: 'unreachable' });
  t.bus.emit({ type: 'autopilot.alert', kind: 'unreachable' });
  t.bus.emit({ type: 'autopilot.alert', kind: 'invalid_key' });
  await t.notifier.idle();
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toEqual([expect.stringContaining('không kết nối được Claude API'), expect.stringContaining('khóa API bị từ chối')]);
  t.advance(16);
  t.bus.emit({ type: 'autopilot.alert', kind: 'unreachable' });
  await t.notifier.idle();
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toHaveLength(3);
});

test('watchdog ignores autopilot-only setup', async () => {
  const t = await setup();
  t.repo.update(t.repo.create({ platform: 'fake', displayName: 'Shop tắt' }).id, { mode: 'off' }); // not served by anyone
  t.roster.set(t.shop.id, 'autopilot');
  t.duty.lastActivityAt = t.clock.now.toISOString();
  t.advance(20);
  await t.notifier.tick();
  expect(t.alerts()).toEqual([]);
});

test('watchdog still alerts when one shop is on mcp', async () => {
  const t = await setup();
  const other = t.repo.update(t.repo.create({ platform: 'fake', displayName: 'Shop MCP' }).id, { mode: 'auto' });
  t.roster.set(t.shop.id, 'autopilot');
  expect(t.roster.holder(other.id)).toBe('mcp');
  t.duty.lastActivityAt = t.clock.now.toISOString();
  t.advance(20);
  await t.notifier.tick();
  expect(t.alerts().at(-1)).toContain('😴 Claude đã ngừng trực');
});

test('shadow week: a dry-run send raises no failure alert; an owner approval from Telegram gets one "recorded, not sent" note', async () => {
  const t = await setup();
  const b = t.buyer('hi');
  t.bus.emit({ type: 'outbox.failed', shopId: t.shop.id, conversationId: b.conversationId, outboxId: 'o1', reason: 'dry_run', origin: 'ai_auto' });
  await t.notifier.idle();
  expect(t.alerts()).toEqual([]);
  t.bus.emit({ type: 'outbox.failed', shopId: t.shop.id, conversationId: b.conversationId, outboxId: 'o2', reason: 'dry_run', origin: 'owner_telegram' });
  await t.notifier.idle();
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toEqual(['42:🧪 Chạy thử: tin cho Khách Hà (Shop Hà) đã được ghi lại, chưa gửi cho khách']);
});

test('a failed send names its cause when it is one the owner must act on', async () => {
  const t = await setup();
  const b = t.buyer('hi');
  t.bus.emit({ type: 'outbox.failed', shopId: t.shop.id, conversationId: b.conversationId, outboxId: 'o1', reason: 'unconfirmed', origin: 'owner_telegram' });
  await t.notifier.idle();
  expect(t.alerts().filter((a) => a.startsWith('42:'))).toEqual(['42:❗ Gửi tin cho Khách Hà (Shop Hà) thất bại: chưa chắc đã gửi — xem trên sàn trước khi gửi lại']);
});
