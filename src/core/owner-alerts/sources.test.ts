import { beforeEach, describe, expect, it } from 'vitest';
import type { Shop, ShopProblem } from '../domain';
import { replyFixture } from '../replies/test-helpers';
import type { Watched } from '../stats/service-watch';
import type { StockPage } from '../stock/stock-page';
import type { TrackDetail } from '../tracking/tracking';
import { claudeSource } from './claude-source';
import { alertSources, type SourceDeps } from './sources';
import type { Found, Source } from './types';

const HOUR = 3_600_000;
let f: ReturnType<typeof replyFixture>;
let waiting: Watched[];
let orders: TrackDetail[];
let stock: Pick<StockPage, 'openedAt' | 'rows' | 'toChange'>;
let now: number;
let sources: Source[];

beforeEach(() => {
  f = replyFixture();
  waiting = [];
  orders = [];
  stock = { openedAt: 'x', rows: [], toChange: [] };
  now = Date.now();
  const deps: SourceDeps = { ...f, shops: f.repo, waiting: () => waiting, badlyRated: () => [], toFollow: () => orders, stock: () => stock, now: () => now };
  sources = alertSources(deps);
});
const ask = (name: string): Found[] | null => sources.find((s) => s.name === name)!.read();
const keys = (name: string) => ask(name)?.map((x) => x.key);

describe('drafts', () => {
  it('lists each draft that waits for the owner, until it is settled', () => {
    const { conversationId } = f.buyer('Cho mình trả hàng');
    const { escalation } = f.escalations.open({ conversationId, category: 'return_refund', reason: 'x', draftText: 'Dạ' });
    expect(ask('drafts')).toEqual([{ key: `draft:${escalation.id}`, problem: { kind: 'draft', shopId: f.shop.id, conversationId, buyer: 'Khách Hà' } }]);
    f.escalations.resolve(escalation.id, 'ignored');
    expect(ask('drafts')).toEqual([]);
  });
});

describe('failed replies', () => {
  const fail = (text: string, reason = 'send_failed') => {
    const { conversationId } = f.buyer('Còn hàng không');
    const queued = f.outbox.enqueue({ conversationId, text, origin: 'human_app', basedOnMessageId: f.inbox.stats(conversationId).latestMessageId, splitLines: true });
    if (queued.status !== 'queued') throw new Error(queued.status);
    f.outbox.markFailed(queued.outboxId, reason);
    return { conversationId, ids: queued.outboxIds };
  };
  const seller = (text: string, inMs: number, platformMessageId = `s${inMs}`) => f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text, platformMessageId, sentAt: new Date(Date.now() + inMs).toISOString() }));

  it('are listed with their cause', () => {
    const { conversationId, ids } = fail('Dạ còn ạ', 'logged_out');
    expect(ask('failed')).toEqual([{ key: `failed:${ids[0]}`, problem: { kind: 'failed', shopId: f.shop.id, conversationId, buyer: 'Khách Hà', cause: 'logged_out' } }]);
  });

  it('a dry run is not a failure', () => {
    fail('Dạ còn ạ', 'dry_run');
    expect(ask('failed')).toEqual([]);
  });

  it('are solved when put aside', () => {
    f.outbox.dismiss(fail('Dạ còn ạ').ids[0]!);
    expect(ask('failed')).toEqual([]);
  });

  it('are solved when the chat is marked done', () => {
    f.inbox.setState(fail('Dạ còn ạ').conversationId, 'handled');
    expect(ask('failed')).toEqual([]);
  });

  it('are solved when the shop answers later, here or on the platform', () => {
    fail('Dạ còn ạ');
    seller('Dạ shop còn 3 cái ạ', 60_000);
    expect(ask('failed')).toEqual([]);
  });

  it('are solved when the message did arrive', () => {
    fail('Dạ còn ạ', 'unconfirmed');
    seller('Dạ còn ạ', 1);
    expect(ask('failed')).toEqual([]);
  });

  it('stay when only another line of the same reply went out', () => {
    const { ids } = fail('Dạ còn ạ\nMình lấy mấy cái ạ');
    f.outbox.markSent(ids[1]!, 'line2');
    seller('Mình lấy mấy cái ạ', 5_000, 'line2');
    expect(keys('failed')).toEqual([`failed:${ids[0]}`]);
  });

  it('are forgotten after a week, and with their shop', () => {
    fail('Dạ còn ạ');
    now += 8 * 24 * HOUR;
    expect(ask('failed')).toEqual([]);
    now = Date.now();
    expect(ask('failed')).toHaveLength(1);
    f.repo.remove(f.shop.id);
    expect(ask('failed')).toEqual([]);
  });

  it('from before this version are not news', () => {
    fail('Dạ còn ạ');
    f.db.prepare('UPDATE outbox SET failed_at = NULL').run();
    expect(ask('failed')).toEqual([]);
  });
});

describe('waiting buyers', () => {
  const wait = (conversationId: string, sure = true): Watched => ({ sure, wait: { shopId: f.shop.id, conversationId, from: 1000, lastAsked: 1000, until: null, by: null } });

  it('name the wait, not the chat', () => {
    const { conversationId } = f.buyer('Alo');
    waiting = [wait(conversationId)];
    expect(ask('waiting')).toEqual([{ key: `waiting:${conversationId}:1000`, problem: { kind: 'waiting', shopId: f.shop.id, conversationId, buyer: 'Khách Hà' }, unsure: false }]);
  });

  it('with a draft are left to the draft', () => {
    const { conversationId } = f.buyer('Alo');
    waiting = [wait(conversationId)];
    f.escalations.open({ conversationId, category: 'other', reason: 'x', draftText: 'Dạ' });
    expect(ask('waiting')).toEqual([]);
  });

  it('are not sure while somebody types, or before the chats were read', () => {
    const { conversationId } = f.buyer('Alo');
    waiting = [wait(conversationId, false)];
    expect(ask('waiting')).toMatchObject([{ unsure: true }]);
    waiting = [wait(conversationId)];
    f.holds.hold(conversationId);
    expect(ask('waiting')).toMatchObject([{ unsure: true }]);
    f.holds.release(conversationId);
    expect(ask('waiting')).toMatchObject([{ unsure: false }]);
  });
});

describe('returns', () => {
  const order = (id: string, inHours: number, open = true) => {
    const by = new Date(now + inHours * HOUR).toISOString();
    return { shopId: 's', platformOrderId: id, problems: open ? [{ kind: 'reply_due', amount: 1, by }] : [], returns: [{ key: `r|${id}`, replyBy: by }] } as unknown as TrackDetail;
  };

  it('lists open deadlines, not those settled or passed', () => {
    orders = [order('A', 30), order('SETTLED', 20, false), order('PASSED', -1)];
    expect(ask('returns')!.map((x) => x.problem)).toMatchObject([{ kind: 'return', orderId: 'A' }]);
  });

  it('a new deadline is a new one', () => {
    orders = [order('A', 2)];
    const [before] = keys('returns')!;
    orders = [order('A', 40)];
    expect(keys('returns')).not.toEqual([before]);
  });
});

describe('unusual orders', () => {
  const flag = (id: string, reason: string, news: number, over = { active: 1, dismissed: null as string | null }) => {
    f.order('c1', { platformOrderId: id });
    f.db.prepare("INSERT INTO order_flags (shop_id, platform_order_id, reason, subject, detail, first_seen_at, active, dismissed_at, news) VALUES (?, ?, ?, '', 'chi tiết', '2027-01-01', ?, ?, ?)").run(f.shop.id, id, reason, over.active, over.dismissed, news);
  };

  it('are news only when they were found as such', () => {
    flag('D1', 'low_price', 1);
    flag('D2', 'large_order', 0);
    flag('OVER', 'low_price', 1, { active: 0, dismissed: null });
    flag('SEEN', 'low_price', 1, { active: 1, dismissed: '2027-01-02' });
    expect(ask('orders')).toMatchObject([
      { key: `order:${f.shop.id}:D1:low_price`, old: false },
      { key: `order:${f.shop.id}:D2:large_order`, old: true },
    ]);
  });
});

describe('stock', () => {
  const row = (id: string, low: boolean) => ({ id, name: `Hàng ${id}`, low, listings: 1 }) as StockPage['rows'][number];
  const listing = (goodsId: string, sellable = 0, why = 'oversell') => ({ goodsId, sellable, why }) as StockPage['toChange'][number];

  it('tells sold out while listed from running low', () => {
    stock = { openedAt: 'x', rows: [row('a', true), row('b', true), row('c', false)], toChange: [listing('a'), listing('a'), listing('c', 2), listing('c', 5, 'sold_out')] };
    expect(ask('stock')).toMatchObject([
      { key: 'sold_out:a', problem: { state: 'sold_out', name: 'Hàng a', listings: 2 } },
      { key: 'low:b', problem: { state: 'low' } },
    ]);
  });

  it('can’t tell before the count has started', () => {
    stock = { openedAt: null, rows: [row('a', true)], toChange: [] };
    expect(ask('stock')).toBeNull();
  });
});

describe('shops', () => {
  const MIN = 60_000;
  let offline: boolean;
  let attended: boolean;
  let second: string;
  const look = () => alertSources({ ...f, shops: f.repo, waiting: () => [], badlyRated: () => [], toFollow: () => [], stock: () => stock, offline: () => offline, attended: () => attended }).find((s) => s.name === 'shops')!.read()!;
  const mark = (id: string, problem: ShopProblem) => f.repo.update(id, { status: problem === 'logged_out' || problem === 'verification_required' ? 'needs_login' : 'degraded', problem });

  beforeEach(() => {
    offline = false;
    attended = true;
    second = f.repo.create({ platform: 'fake', displayName: 'Shop Hai' }).id;
  });

  it('a login is told right away, a part that could not be read after 15 minutes', () => {
    expect(look()).toEqual([]);
    mark(f.shop.id, 'verification_required');
    mark(second, 'orders');
    expect(look()).toEqual([
      { key: `shop:${f.shop.id}:login`, problem: { kind: 'shop', shopId: f.shop.id, state: 'verification_required' } },
      { key: `shop:${second}:unread`, problem: { kind: 'shop', shopId: second, state: 'orders' }, after: 15 * MIN },
    ]);
  });

  it('a shared cause is one problem, however many shops notice it', () => {
    mark(f.shop.id, 'shopmanager_closed');
    const [one] = look();
    mark(second, 'shopmanager_closed');
    expect(look()).toEqual([{ key: one!.key, problem: { kind: 'shops', state: 'shopmanager_closed', shopIds: [f.shop.id, second] }, after: 5 * MIN }]);
    mark(f.shop.id, 'changed');
    mark(second, 'changed');
    expect(look()).toEqual([{ key: `shops:changed:${f.shop.platform}`, problem: { kind: 'shops', state: 'changed', platform: f.shop.platform, shopIds: [f.shop.id, second] } }]);
  });

  it('without a network the Mac is named, and no shop for what the network explains', () => {
    mark(f.shop.id, 'unreachable');
    mark(second, 'messages');
    offline = true;
    expect(look()).toEqual([{ key: 'shops:offline', problem: { kind: 'shops', state: 'offline', shopIds: [] }, after: 10 * MIN, unsure: false }]);
    mark(second, 'logged_out');
    expect(look().map((x) => x.key)).toEqual([`shop:${second}:login`, 'shops:offline']);
  });

  it('network trouble waits for somebody at the Mac', () => {
    attended = false;
    mark(f.shop.id, 'unreachable');
    expect(look()).toMatchObject([{ key: 'shops:unreachable', unsure: true }]);
    offline = true;
    expect(look()).toMatchObject([{ key: 'shops:offline', unsure: true }]);
  });
});

describe('Claude', () => {
  let duty: { onDuty: boolean; lastActivityAt: string | null };
  let holder: 'mcp' | 'autopilot';
  let autopilot: { enabled: boolean; keyInvalid: boolean };
  let workedAt: string;
  const start = () =>
    claudeSource({ bus: f.bus, settings: f.settings, shops: { list: () => f.repo.list() as Shop[] }, roster: { holder: () => holder }, duty: () => duty, autopilot: () => autopilot, workedSince: (iso) => workedAt > iso, now: () => now });
  let source: Source;
  const states = () => source.read()!.map((x) => (x.problem as { state: string }).state);

  beforeEach(() => {
    duty = { onDuty: true, lastActivityAt: new Date(now).toISOString() };
    holder = 'mcp';
    autopilot = { enabled: true, keyInvalid: false };
    workedAt = '';
    source = start();
  });

  it('off duty for more than 10 minutes, until it is back', () => {
    expect(states()).toEqual([]);
    duty.onDuty = false;
    now += 9 * 60_000;
    expect(states()).toEqual([]);
    now += 2 * 60_000;
    expect(states()).toEqual(['off_duty']);
    duty.onDuty = true;
    expect(states()).toEqual([]);
  });

  it('stays off duty over a restart until somebody sees it again', () => {
    duty.onDuty = false;
    now += HOUR;
    expect(states()).toEqual(['off_duty']);
    duty.lastActivityAt = null;
    source = start();
    expect(states()).toEqual(['off_duty']);
    f.settings.setPaused(true);
    expect(states()).toEqual([]);
  });

  it('the autopilot’s trouble lasts until it is put right, also over a restart', () => {
    holder = 'autopilot';
    autopilot.keyInvalid = true;
    f.bus.emit({ type: 'autopilot.alert', kind: 'invalid_key' });
    source = start();
    expect(states()).toEqual(['invalid_key']);
    autopilot.keyInvalid = false;
    expect(states()).toEqual([]);

    autopilot.enabled = false;
    f.bus.emit({ type: 'autopilot.alert', kind: 'daily_limit' });
    expect(states()).toEqual(['daily_limit']);
    autopilot.enabled = true;
    expect(states()).toEqual([]);

    f.bus.emit({ type: 'autopilot.alert', kind: 'unreachable' });
    expect(states()).toEqual(['unreachable']);
    workedAt = new Date(now + 1000).toISOString();
    expect(states()).toEqual([]);
  });

  it('a shop that is off needs nobody', () => {
    duty = { onDuty: false, lastActivityAt: new Date(now - HOUR).toISOString() };
    f.repo.update(f.shop.id, { mode: 'off' });
    expect(states()).toEqual([]);
  });
});
