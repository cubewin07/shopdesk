import path from 'node:path';
import { expect, root, test } from './launch';

const shots = path.join(root, 'test-results', 'track');

test('orders followed from the return page to a claim, with invented returns', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1', SHOPDESK_DEMO_RETURNS: '1' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Bếp Thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  const shot = async (name: string) => {
    for (const [width, height] of [[1440, 900], [1040, 640]] as const) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)).length), `${name} scrolls sideways at ${width}`).toBe(0);
      await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };

  await page.getByTestId('tab-overview').click();
  await expect(page.getByTestId('todo-returnsToAnswer')).toContainText('2');
  // Besides the invented returns, some invented orders are long on their way.
  const [toAnswer, toCheck] = [2, Number(/^\d+/.exec((await page.getByTestId('todo-ordersToCheck').textContent())!)![0])];
  expect(toCheck).toBeGreaterThanOrEqual(5);
  await shot('01-hom-nay');
  await page.getByTestId('todo-returnsToAnswer').click();
  const rows = page.getByTestId('track-order');
  const row = (text: string) => rows.filter({ hasText: text });
  await expect(rows).toHaveCount(toAnswer + toCheck);
  await expect(rows.first()).toContainText('còn 2 giờ');
  await shot('02-can-lam');

  // Kept after everything came back: the owner asks, and the order waits for the money.
  await row('Phí hoa hồng tiếp thị liên kết').click();
  const sheet = page.getByTestId('track-order-sheet');
  await expect(sheet).toContainText('Còn lại sau mọi khoản');
  await shot('03-mot-don');
  await sheet.getByRole('button', { name: 'Đã khiếu nại' }).click();
  await expect(sheet.getByRole('button', { name: 'Đưa lại vào Cần làm' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(toAnswer + toCheck - 1);

  // The goods are there after all.
  await row('shop chưa xác nhận').first().click();
  await sheet.getByRole('button', { name: 'Về đủ, bán lại được' }).click();
  await expect(sheet).toContainText('đã nhận, bán lại được');
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(toAnswer + toCheck - 2);

  // Let go: it is added up under Đã xong.
  await row('Chương trình quảng bá').click();
  await sheet.getByRole('button', { name: 'Chấp nhận mất' }).click();
  await expect(sheet.getByRole('button', { name: 'Đưa lại vào Cần làm' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: /^Đang trả/ }).click();
  await expect(rows.filter({ hasText: 'Đã khiếu nại' })).toHaveCount(1);
  await shot('04-dang-tra');
  await page.getByRole('radio', { name: /^Chờ tiền/ }).click();
  await shot('05-cho-tien');
  await page.getByRole('radio', { name: /^Đã xong/ }).click();
  await expect(page.getByTestId('track-lost')).toHaveCount(1);
  await expect(page.getByTestId('track-lost')).toContainText('32.000');
  await shot('06-da-xong');
  expect(app).toBeTruthy();
});
