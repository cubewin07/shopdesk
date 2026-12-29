// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { ReplyCount } from '../../../core/stats/replies';
import { DEFAULT_SERVICE_SETTINGS } from '../../../core/stats/service-settings';
import type { ReplyFigures } from '../../../core/stats/sources';
import type { RepliesView, ShopDeskApi } from '../../../shared/ipc';
import type { CarePeriod } from './period';
import { RepliesPart } from './RepliesPart';

afterEach(cleanup);

const MIN = 60_000;
const shops = [
  { id: 'a', displayName: 'Bếp A', platform: 'shopee' },
  { id: 'l', displayName: 'Laz L', platform: 'lazada' },
] as Shop[];
const figures = (over: Partial<ReplyFigures> = {}): ReplyFigures => ({ asked: 0, answered: 0, medianMs: null, averageMs: null, claude: { answered: 0, medianMs: null }, people: { answered: 0, medianMs: null }, ...over });
const count = (over: Partial<ReplyFigures> = {}, received = over.asked ?? 0): ReplyCount => ({ received, figures: figures(over) });
const all = count({ asked: 20, answered: 18, medianMs: 6 * MIN, averageMs: 80 * MIN, claude: { answered: 12, medianMs: 20_000 }, people: { answered: 6, medianMs: 40 * MIN } }, 55);

const view = (over: Partial<RepliesView> = {}): RepliesView => ({
  bucket: 'day',
  total: all,
  shops: [{ shopId: 'a', count: all }, { shopId: 'l', count: null }],
  columns: [
    { at: '2026-02-01T17:00:00.000Z', count: count({ asked: 20, answered: 18, medianMs: 6 * MIN }) },
    { at: '2026-02-02T17:00:00.000Z', count: null },
  ],
  hours: Array.from({ length: 24 }, (_, h) => (h === 9 ? count({ asked: 12, answered: 11, medianMs: 2 * MIN }) : h === 21 ? count({ asked: 7, answered: 6, medianMs: 50 * MIN }) : h === 3 ? count({ asked: 1, answered: 1, medianMs: 400 * MIN }) : count())),
  ...over,
});

function mount(report: RepliesView = view(), period: CarePeriod = { kind: '30d' }) {
  const askedChats = vi.fn(async () => [{ conversationId: 'c9', shopId: 'a', buyerName: 'Khách Thử', text: '<b>chảo</b> dùng bếp từ được không', at: new Date().toISOString() }]);
  window.shopdesk = {
    service: {
      replies: vi.fn(async () => report),
      waiting: vi.fn(async () => [
        { conversationId: 'c1', shopId: 'a', buyerName: 'Khách Một', since: new Date(Date.now() - 45 * MIN).toISOString() },
        { conversationId: 'c2', shopId: 'gone', buyerName: 'Khách Hai', since: new Date(Date.now() - 90 * MIN).toISOString() },
      ]),
      settings: vi.fn(async () => DEFAULT_SERVICE_SETTINGS),
      questions: vi.fn(async () => ({ chats: 30, topics: [{ topic: 'induction', chats: 8 }, { topic: 'price', chats: 2 }] })),
      askedChats,
    },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  const onOpenConversation = vi.fn();
  render(<RepliesPart shops={shops} allShops={shops} period={period} onPeriod={() => {}} onOpenConversation={onOpenConversation} />);
  return { onOpenConversation, askedChats };
}

test('how many got an answer, how long they waited, and who answered', async () => {
  mount();
  expect((await screen.findByTestId('replies-headline')).textContent).toBe('Đã trả lời 90%của 20 lượt hỏi trong 30 ngày');
  expect(screen.getByTestId('replies-received').textContent).toBe('Tin khách gửi55');
  expect(screen.getByTestId('replies-usual').textContent).toContain('6 phút');
  expect(screen.getByTestId('replies-average').textContent).toContain('1 giờ 20 phút');
  expect(screen.getByTestId('replies-claude').textContent).toBe('Claude trả lời12thường sau dưới 1 phút');
  expect(screen.getByTestId('replies-people').textContent).toBe('Người trả lời6thường sau 40 phút');
});

test('a shop whose chats are not read says so, and is not 0%', async () => {
  mount(view({ total: { received: 55, figures: { ...all.figures, unread: ['l'], completeFrom: '2026-02-01T03:00:00.000Z' } } }));
  const row = await screen.findByTestId('replies-shop-Laz L');
  expect(row.textContent).toContain('Chưa đọc được');
  expect(row.textContent).not.toContain('0');
  expect(screen.getByText('Chưa đọc được tin nhắn của: Laz L')).toBeTruthy();
  expect(screen.getByText(/^Có thể còn thiếu tin nhắn cũ hơn/)).toBeTruthy();
});

test('no chats read at all: words instead of figures', async () => {
  mount(view({ total: null }));
  expect((await screen.findByTestId('replies-unread')).textContent).toContain('chưa biết khách chờ bao lâu');
  expect(screen.queryByTestId('replies-headline')).toBeNull();
  expect(screen.queryByTestId('asked-chart')).toBeNull();
});

test('nobody asked is said in words, with no share', async () => {
  mount(view({ total: count() }));
  expect((await screen.findByTestId('replies-headline')).textContent).toBe('Không có khách nào hỏi.');
  expect(screen.getByTestId('replies-usual').textContent).toContain('–');
});

test('buyers waiting too long, of the shops shown, each opening its chat', async () => {
  const { onOpenConversation } = mount();
  const row = await screen.findByTestId('waiting-c1');
  expect(row.textContent).toContain('chờ 45 phút');
  expect(screen.getByRole('heading', { name: 'Đang chờ quá 30 phút' })).toBeTruthy();
  expect(screen.queryByTestId('waiting-c2')).toBeNull();
  fireEvent.click(row);
  expect(onOpenConversation).toHaveBeenCalledWith('c1');
});

test('the chart names the slowest hour, and every column by mouse and by keyboard', async () => {
  mount();
  const chart = await screen.findByTestId('asked-chart');
  const says = () => screen.getByTestId('asked-readout').textContent;
  // One answer at 3h is too few to call that hour slow.
  expect(says()).toBe('Khách chờ lâu nhất lúc 21–22h: thường 50 phút');
  fireEvent.mouseEnter(screen.getByTestId('asked-9'));
  expect(says()).toBe('9–10h: 12 lượt hỏi, trả lời 11, thường sau 2 phút');
  fireEvent.click(screen.getByRole('radio', { name: 'Theo ngày' }));
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(says()).toBe('02/02: 20 lượt hỏi, trả lời 18, thường sau 6 phút');
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(says()).toBe('03/02: chưa tới');
  fireEvent.keyDown(chart, { key: 'Escape' });
  expect(says()).toBe('');
});

test('one day has only its hours to choose', async () => {
  mount(view({ bucket: 'hour' }), { kind: 'today' });
  await screen.findByTestId('asked-chart');
  expect(screen.queryByTestId('asked-by')).toBeNull();
});

test('a question opens the chats behind it, with what the buyer wrote as plain text', async () => {
  const { askedChats, onOpenConversation } = mount();
  const row = await screen.findByTestId('question-induction');
  expect(row.textContent).toContain('8 khách');
  fireEvent.click(row);
  const chat = await screen.findByTestId('asked-c9');
  expect(askedChats).toHaveBeenCalledWith({ period: { kind: '30d' }, shopIds: ['a', 'l'] }, 'induction');
  expect(chat.textContent).toContain('<b>chảo</b>');
  expect(chat.querySelector('b')).toBeNull();
  fireEvent.click(chat);
  await waitFor(() => expect(onOpenConversation).toHaveBeenCalledWith('c9'));
});
