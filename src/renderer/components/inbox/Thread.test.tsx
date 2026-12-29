// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { StoredMessage } from '../../../core/inbox/inbox-store';
import { Thread } from './Thread';

test('when a draft card shrinks the thread, the newest message stays in view unless the owner scrolled up', () => {
  let resized = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(fn: () => void) {
        resized = fn;
      }
      observe() {}
      disconnect() {}
    },
  );
  render(<Thread messages={[]} buyerName="Khách Hà" />);
  const el = screen.getByTestId('thread');
  Object.defineProperties(el, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
  resized();
  expect(el.scrollTop).toBe(900);
  el.scrollTop = 100;
  fireEvent.scroll(el);
  resized();
  expect(el.scrollTop).toBe(100);
  vi.unstubAllGlobals();
});

afterEach(cleanup);

const NOW = new Date(2026, 11, 12, 15, 0, 0).getTime();
const localIso = (year: number, monthIndex: number, day: number, hour: number, minute: number) =>
  new Date(year, monthIndex, day, hour, minute, 0).toISOString();

const msg = (n: number, over: Partial<StoredMessage> = {}): StoredMessage => ({
  id: `id${n}`,
  platformMessageId: `m${n}`,
  sender: n % 2 ? 'buyer' : 'seller_human',
  kind: 'text',
  text: `tin ${n}`,
  sentAt: localIso(2026, 11, 12, 14, n),
  origin: 'observed',
  ...over,
});

test('auto-scroll survives a scrollIntoView that returns a promise (newer Chromium)', () => {
  Element.prototype.scrollIntoView = function () {
    return Promise.resolve() as unknown as void;
  };
  const { rerender } = render(<Thread messages={[msg(1)]} buyerName="Khách Hà" now={NOW} />);
  rerender(<Thread messages={[msg(1), msg(2)]} buyerName="Khách Hà" now={NOW} />);
  rerender(<Thread messages={[msg(1), msg(2), msg(3)]} buyerName="Khách Hà" now={NOW} />);
  expect(screen.getByText('tin 3')).toBeTruthy();
  expect(screen.getByTestId('thread').querySelectorAll('[data-sender="seller_human"]').length).toBe(1);
});

test('renders day separators for older dates (dd/MM), yesterday (Hôm qua), and today (Hôm nay)', () => {
  const messages = [
    msg(1, { sentAt: localIso(2026, 11, 5, 9, 30), text: 'ngày 5' }),
    msg(2, { sentAt: localIso(2026, 11, 11, 18, 0), text: 'hôm qua' }),
    msg(3, { sentAt: localIso(2026, 11, 12, 10, 15), text: 'hôm nay' }),
  ];
  render(<Thread messages={messages} buyerName="Khách Hà" now={NOW} />);
  expect(screen.getAllByTestId('day-separator').map((el) => el.textContent)).toEqual(['05/12', 'Hôm qua', 'Hôm nay']);
});

test('groups consecutive messages from the same sender within 3 minutes and splits across 4 minutes, sender changes, or day boundaries', () => {
  const messages = [
    msg(1, { sender: 'buyer', sentAt: localIso(2026, 11, 11, 23, 59), text: 'đêm qua' }),
    // Same sender, only 2 min later, but crosses midnight -> must NOT group
    msg(2, { sender: 'buyer', sentAt: localIso(2026, 11, 12, 0, 1), text: 'rạng sáng' }),
    // Same sender, 2 min later, same day -> grouped
    msg(3, { sender: 'buyer', sentAt: localIso(2026, 11, 12, 0, 3), text: 'thêm câu nữa' }),
    // Same sender, 4 min after msg 3 -> new group
    msg(4, { sender: 'buyer', sentAt: localIso(2026, 11, 12, 0, 7), text: '4 phút sau' }),
    // Different sender 1 min later -> new group
    msg(5, { sender: 'seller_ai', sentAt: localIso(2026, 11, 12, 0, 8), text: 'Dạ ạ' }),
  ];
  render(<Thread messages={messages} buyerName="Khách Hà" now={NOW} />);

  const labels = screen.getAllByTestId('sender-label');
  expect(labels).toHaveLength(4);

  const thread = screen.getByTestId('thread');
  const bubbles = [...thread.querySelectorAll('[data-sender]')];
  expect(bubbles.map((b) => b.getAttribute('data-grouped'))).toEqual(['false', 'false', 'true', 'false', 'false']);
});

test('Claude and Bạn are named with an icon; the buyer, named above the chat, gets only the time on screen', () => {
  const messages = [
    msg(1, { sender: 'buyer', sentAt: localIso(2026, 11, 12, 10, 0), text: 'khách hỏi' }),
    msg(2, { sender: 'seller_ai', sentAt: localIso(2026, 11, 12, 10, 1), text: 'claude đáp' }),
    msg(3, { sender: 'seller_human', sentAt: localIso(2026, 11, 12, 10, 2), text: 'chủ shop đáp' }),
  ];
  render(<Thread messages={messages} buyerName="Khách Hà" now={NOW} />);

  const labels = screen.getAllByTestId('sender-label');
  expect(labels[0]!.querySelector('.sr-only')!.textContent).toBe('Khách Hà');
  expect(labels[0]!.textContent).toContain('10:00');
  expect(labels[0]!.querySelector('svg')).toBeNull();

  expect(labels[1]!.textContent).toContain('Claude');
  expect(labels[1]!.className).toContain('text-jade');
  expect(labels[1]!.querySelector('svg')).toBeTruthy();

  expect(labels[2]!.textContent).toContain('Bạn');
  expect(labels[2]!.querySelector('svg')).toBeTruthy();
});

test('shows Tin mới ↓ pill instead of auto-scrolling when scrolled up, and scrolls on click', () => {
  const scrollSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollSpy;

  const { rerender } = render(<Thread messages={[msg(1)]} buyerName="Khách Hà" now={NOW} />);
  expect(scrollSpy).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('new-messages-pill')).toBeNull();

  // Appending while near bottom auto-scrolls and keeps pill hidden
  rerender(<Thread messages={[msg(1), msg(2)]} buyerName="Khách Hà" now={NOW} />);
  expect(scrollSpy).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId('new-messages-pill')).toBeNull();

  // Simulate user scrolling up
  const thread = screen.getByTestId('thread');
  Object.defineProperty(thread, 'scrollHeight', { value: 1000, configurable: true });
  Object.defineProperty(thread, 'clientHeight', { value: 400, configurable: true });
  Object.defineProperty(thread, 'scrollTop', { value: 100, writable: true, configurable: true });
  fireEvent.scroll(thread);

  // New message arrives while scrolled up -> no auto-scroll, pill appears
  rerender(<Thread messages={[msg(1), msg(2), msg(3)]} buyerName="Khách Hà" now={NOW} />);
  expect(scrollSpy).toHaveBeenCalledTimes(2);
  const pill = screen.getByTestId('new-messages-pill');
  expect(pill.textContent).toBe('Tin mới ↓');

  // Clicking the pill scrolls to bottom and hides the pill
  fireEvent.click(pill);
  expect(scrollSpy).toHaveBeenCalledTimes(3);
  expect(screen.queryByTestId('new-messages-pill')).toBeNull();
});

test('photos, stickers and cards show what they are in Vietnamese, not raw codes', () => {
  render(
    <Thread
      messages={[
        msg(1, { kind: 'image', text: null }),
        msg(3, { kind: 'product_card', text: 'CHẢO CHỐNG DÍNH VÂN ĐÁ' }),
        msg(5, { kind: 'sticker', text: null }),
        msg(7, { kind: 'order_card', text: 'Đơn #2790' }),
      ]}
      buyerName="Khách"
      now={NOW}
    />,
  );
  const text = screen.getByTestId('thread').textContent ?? '';
  expect(text).toContain('Hình ảnh');
  expect(text).toContain('Thẻ sản phẩm: CHẢO CHỐNG DÍNH VÂN ĐÁ');
  expect(text).toContain('Nhãn dán');
  expect(text).toContain('Thẻ đơn hàng: Đơn #2790');
  expect(text).not.toContain('[image]');
});

test('platform notices in a row are one line with the newest of them, and open on click', () => {
  const bot = (n: number, text: string) => msg(n, { sender: 'platform_bot', kind: 'other', text });
  render(<Thread messages={[msg(1), bot(2, 'Đã đặt đơn'), bot(3, 'Đã đóng gói'), bot(4, 'Đang giao'), msg(5), bot(6, 'Đã giao')]} buyerName="Khách Hà" now={NOW} />);
  const [run, single] = screen.getAllByTestId('notices');
  expect(run!.textContent).toContain('3 thông báo từ sàn');
  expect(run!.textContent).toContain('Đang giao');
  expect(run!.textContent).not.toContain('Đã đóng gói');
  expect(single!.textContent).toContain('Thông báo từ sàn');
  const button = run!.querySelector('button')!;
  expect(button.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  for (const text of ['Đã đặt đơn', 'Đã đóng gói', 'Đang giao']) expect(run!.textContent).toContain(text);
});

test('notices of different days stay under their own day', () => {
  const bot = (day: number) => msg(day, { sender: 'platform_bot', text: `ngày ${day}`, sentAt: localIso(2026, 11, day, 9, 0) });
  render(<Thread messages={[bot(10), bot(12)]} buyerName="Khách Hà" now={NOW} />);
  expect(screen.getAllByTestId('notices')).toHaveLength(2);
  expect(screen.getAllByTestId('day-separator')).toHaveLength(2);
});

test('an opened line of notices stays open when another one arrives', () => {
  const bot = (n: number) => msg(n, { sender: 'platform_bot', text: `báo ${n}` });
  const { rerender } = render(<Thread messages={[bot(1), bot(2)]} buyerName="Khách Hà" now={NOW} />);
  fireEvent.click(screen.getByTestId('notices').querySelector('button')!);
  rerender(<Thread messages={[bot(1), bot(2), bot(3)]} buyerName="Khách Hà" now={NOW} />);
  expect(screen.getByTestId('notices').textContent).toContain('báo 1');
});

test('a line marks where the unread messages start, and stays there while the chat is open', () => {
  const all = [msg(1), msg(2), msg(3, { sender: 'buyer' }), msg(4, { sender: 'buyer' })];
  const { rerender } = render(<Thread messages={[]} buyerName="Khách Hà" unread={2} />);
  rerender(<Thread messages={all} buyerName="Khách Hà" unread={2} />);
  const line = screen.getByTestId('unread-line');
  expect(line.textContent).toBe('Tin chưa đọc');
  expect(line.nextElementSibling!.textContent).toContain(all[2]!.text);
  rerender(<Thread messages={[...all, msg(5, { sender: 'buyer' })]} buyerName="Khách Hà" unread={0} />);
  expect(screen.getByTestId('unread-line').nextElementSibling!.textContent).toContain(all[2]!.text);
});

test('no line in a chat that is all new, or all read', () => {
  const { unmount } = render(<Thread messages={[msg(1), msg(3)]} buyerName="Khách Hà" unread={2} />);
  expect(screen.queryByTestId('unread-line')).toBeNull();
  unmount();
  render(<Thread messages={[msg(1), msg(3)]} buyerName="Khách Hà" unread={0} />);
  expect(screen.queryByTestId('unread-line')).toBeNull();
});

test('a short chat stands just above the reply box, not at the top', () => {
  render(<Thread messages={[msg(1)]} buyerName="Khách Hà" />);
  const top = screen.getByTestId('thread').firstElementChild!;
  expect(top.className).toBe('mt-auto');
  expect(top.nextElementSibling!.textContent).toContain('tin 1');
});

test("a buyer's photo is shown in the chat, and opens large", () => {
  render(<Thread messages={[msg(1, { kind: 'image', text: null, photo: { width: 400, height: 300 } })]} buyerName="Khách Hà" />);
  const small = screen.getByRole('button', { name: 'Xem ảnh lớn, Khách Hà gửi' });
  expect(small.querySelector('img')!.getAttribute('src')).toBe('shopdesk-photo://thumb/id1');
  fireEvent.click(small);
  const dialog = screen.getByRole('dialog', { name: 'Ảnh Khách Hà gửi' });
  expect(dialog.querySelector('img')!.getAttribute('src')).toBe('shopdesk-photo://full/id1');
  fireEvent.keyDown(document, { key: 'Escape' });
});

test('a photo that does not load says so and can be tried again', () => {
  render(<Thread messages={[msg(1, { kind: 'image', text: null, photo: { width: 400, height: 300 } })]} buyerName="Khách Hà" />);
  fireEvent.error(screen.getByTestId('thread').querySelector('img')!);
  expect(screen.getByTestId('thread').textContent).toContain('Không tải được ảnh');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(screen.getByTestId('thread').querySelector('img')!.getAttribute('src')).toBe('shopdesk-photo://thumb/id1?try=1');
});

test('a photo ShopDesk has no link to is still named', () => {
  render(<Thread messages={[msg(1, { kind: 'image', text: null })]} buyerName="Khách Hà" />);
  expect(screen.getByText('Hình ảnh')).toBeTruthy();
  expect(screen.getByTestId('thread').querySelector('img')).toBeNull();
});
