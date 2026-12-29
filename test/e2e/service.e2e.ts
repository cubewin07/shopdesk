import Database from 'better-sqlite3';
import path from 'node:path';
import { expect, root, test, type Page } from './launch';

// Chăm sóc khách with invented chats: reply speed, what buyers ask and complain about, and the settings behind the warnings.
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(root, 'test-results', 'service', `${name}.png`), animations: 'disabled' });
const MIN = 60_000;
const DAY = 86_400_000;

const ASKED = ['Chảo này dùng bếp từ được không shop', 'Nồi size 24 còn hàng không ạ', 'Phí ship về Đà Nẵng bao nhiêu vậy shop', 'Bao giờ em nhận được hàng', 'Chảo bao nhiêu tiền ạ', 'Bảo hành mấy tháng shop ơi'];

/** Two weeks of chats that were read and answered, and one buyer nobody answered for 50 minutes. */
function seedChats(userData: string): void {
  const db = new Database(path.join(userData, 'shopdesk.sqlite'));
  try {
    const { id: shop } = db.prepare(`SELECT id FROM shops`).get() as { id: string };
    const chat = db.prepare(`INSERT INTO conversations (id, shop_id, platform_conversation_id, buyer_name, last_message_at, last_message_from, needs_reply) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const say = db.prepare(`INSERT INTO messages (id, shop_id, conversation_id, platform_message_id, sender, kind, text, sent_at, origin) VALUES (?, ?, ?, ?, ?, 'text', ?, ?, 'observed')`);
    const now = Date.now();
    const at = (t: number) => new Date(t).toISOString();
    for (let i = 0; i < 40; i++) {
      const id = `seed-${i}`;
      const asked = now - DAY - i * 8 * 3_600_000 - (i % 5) * 47 * MIN;
      const answered = asked + (2 + (i % 7) * 6) * MIN;
      chat.run(id, shop, id, `Khách ${i + 1}`, at(answered), 'seller_human', 0);
      say.run(`${id}-q`, shop, id, `${id}-q`, 'buyer', ASKED[(i * i) % ASKED.length], at(asked));
      say.run(`${id}-a`, shop, id, `${id}-a`, 'seller_human', 'Dạ có ạ', at(answered));
    }
    chat.run('seed-late', shop, 'seed-late', 'Khách Đợi Lâu', at(now - 50 * MIN), 'buyer', 1);
    say.run('late-q', shop, 'seed-late', 'late-q', 'buyer', 'Shop ơi nồi có nắp kính không', at(now - 50 * MIN));
  } finally {
    db.close();
  }
}

/** Nothing on the page is wider than the window. */
const sideways = (page: Page) => page.evaluate(() => [document.scrollingElement!, ...document.querySelectorAll('[data-testid=reviews], [data-testid=reviews] *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'hidden' && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map((e) => `${e.tagName}.${e.className}`));

test('the owner sees how buyers are answered, what they say, and decides when to be warned', async ({ launch }) => {
  const first = await launch();
  await first.page.getByTestId('add-shop').click();
  await first.page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await first.page.getByLabel('Tên shop').fill('Bếp thử');
  await first.page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(first.page.getByTestId('shop-item-Bếp thử')).toBeVisible();
  await first.page.getByTestId('tab-reviews').click();
  await expect(first.page.getByTestId('review-R1001')).toBeVisible();
  await first.app.close();
  seedChats(first.userData);

  const { page } = await launch({}, first.userData);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Warn already at two low ratings: "Nồi" has them.
  await page.getByTestId('tab-settings').click();
  await page.getByRole('navigation', { name: 'Mục cài đặt' }).getByRole('button', { name: 'Chăm sóc khách' }).click();
  await page.getByTestId('service-lowRatings').selectOption('2');
  await expect(page.getByText('Đã lưu cảnh báo chăm sóc khách')).toBeVisible();
  await shot(page, 'settings');

  await page.getByTestId('tab-reviews').click();
  await expect(page.getByTestId('bad-products').getByRole('button')).toHaveCount(1);
  await shot(page, 'ratings');
  await page.getByTestId('complaint-quality').click();
  await expect(page.getByTestId('reviews-list')).toContainText('bong lớp chống dính');
  await expect(page.getByTestId('reviews-list')).not.toContainText('Đóng gói cẩn thận');

  await page.getByTestId('care-section').getByRole('radio', { name: 'Tốc độ trả lời' }).click();
  await expect(page.getByTestId('replies-headline')).toContainText('Đã trả lời');
  await expect(page.getByTestId('waiting-seed-late')).toContainText('Khách Đợi Lâu');
  await page.getByTestId('asked-chart').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('asked-readout')).toContainText('0–1h');
  await shot(page, 'replies');
  await page.getByTestId('questions').scrollIntoViewIfNeeded();
  await shot(page, 'replies-end');

  await page.setViewportSize({ width: 1040, height: 640 });
  expect(await sideways(page)).toEqual([]);
  await page.getByTestId('replies-headline').scrollIntoViewIfNeeded();
  await shot(page, 'replies-small');
  await page.getByTestId('care-section').getByRole('radio', { name: 'Khách chấm sao' }).click();
  await page.getByTestId('care-period').selectOption('custom');
  await expect(page.getByTestId('reviews-average')).toBeVisible();
  expect(await sideways(page)).toEqual([]);
  await shot(page, 'ratings-small');

  await page.getByTestId('care-section').getByRole('radio', { name: 'Tốc độ trả lời' }).click();
  await page.getByTestId('question-induction').click();
  await expect(page.getByTestId('asked-chats')).toContainText('bếp từ');
  await shot(page, 'asked-small');
  await page.getByTestId('asked-chats').getByRole('button', { name: /Khách/ }).first().click();
  await expect(page.getByTestId('asked-chats')).toHaveCount(0);
  await expect(page.getByTestId('tab-inbox')).toHaveAttribute('aria-current', /.+/);
});
