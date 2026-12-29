import path from 'node:path';
import { expect, root, test } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');

test('orders across shops, linked to the buyer chat, with product lookup', async ({ launch }) => {
  const { app, page } = await launch();
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  // 1. the orders tab lists the synced orders; filtering by status narrows it
  await page.getByTestId('tab-orders').click();
  for (const id of ['2781', '2779', '2790', '2795']) await expect(page.getByTestId(`order-${id}`)).toBeVisible();
  await expect(page.getByTestId('order-2790')).toContainText('Trả hàng/Hoàn tiền');
  await page.screenshot({ path: path.join(shotsDir, '6-orders.png') });
  await page.getByTestId('status-chip-return_refund').click();
  await expect(page.getByTestId('order-2790')).toBeVisible();
  await expect(page.getByTestId('order-2781')).toHaveCount(0);
  await page.getByTestId('status-chip-all').click();

  // 2. the buyer's name opens their conversation in the inbox
  await page.getByTestId('order-2781').getByRole('button', { name: 'Khách Hà' }).click();
  await expect(page.getByTestId('thread')).toContainText('Chảo vân đá 28cm dùng được bếp từ không shop?');

  // 3. the buyer panel shows their orders and follows a status change
  await expect(page.getByTestId('toggle-buyer-panel')).toHaveText('2 đơn');
  await page.getByTestId('toggle-buyer-panel').click();
  await expect(page.getByTestId('buyer-order-2781')).toContainText('Đang giao');
  await expect(page.getByTestId('buyer-order-2779')).toContainText('Hoàn thành');
  await page.getByTestId('dev-tools').locator('summary').click();
  await page.getByTestId('simulate-order').click();
  await expect(page.getByTestId('buyer-order-2781')).toContainText('Đã giao');

  // 4. product lookup by name without accents
  await page.getByTestId('product-search').fill('van da');
  await expect(page.getByText(/24cm · 189\.000\s₫ · còn 12/)).toBeVisible();
  await expect(page.getByText(/28cm · 249\.000\s₫ · hết hàng/)).toBeVisible();
  await page.screenshot({ path: path.join(shotsDir, '7-buyer-orders.png') });
  await app.close();
});

test('unusual orders say why and can be dismissed, and any column sorts from the keyboard', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1' });
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Bếp Minh Phát');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  await page.getByTestId('tab-orders').click();

  // 1. the watch finds them soon after the first sync
  const unusual = page.getByTestId('status-chip-unusual');
  await expect(unusual).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: path.join(shotsDir, '6b-orders-groups.png') });
  await unusual.click();
  await expect(unusual).toHaveAttribute('aria-pressed', 'true');
  const flags = page.locator('[data-testid^="flag-"]');
  const cheap = page.locator('[data-testid$="-low_price"]');
  await expect(cheap).toHaveCount(1);
  await page.screenshot({ path: path.join(shotsDir, '6c-orders-unusual.png') });

  // 2. dismissing takes it off the list; the toast brings it back
  const before = await flags.count();
  await cheap.getByRole('button', { name: /Bỏ qua/ }).click();
  await expect(flags).toHaveCount(before - 1);
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect(flags).toHaveCount(before);

  // 3. a column header sorts from the keyboard, and the smallest window needs no sideways scrolling
  await page.getByTestId('status-chip-all').click();
  await page.getByTestId('sort-total').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('th[aria-sort="descending"]')).toContainText('Tổng');
  for (const [name, width, height] of [['small', 1040, 640], ['large', 1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    for (const id of ['status-chip-all', 'status-chip-unusual']) {
      await page.getByTestId(id).click();
      await expect(page.getByTestId(id)).toHaveAttribute('aria-pressed', 'true');
      const wide = await page.getByTestId('orders').evaluate((el) => [el, ...el.querySelectorAll('.overflow-auto')].filter((e) => e.scrollWidth > e.clientWidth).length);
      expect(wide, `${id} at ${width}`).toBe(0);
      // Nothing is squeezed to a letter per line either.
      expect((await page.locator('tbody tr').first().boundingBox())!.height, `${id} at ${width}`).toBeLessThan(150);
      await page.waitForTimeout(200); // the chips' colours have faded in
      await page.screenshot({ path: path.join(shotsDir, `6d-${name}-${id}.png`) });
    }
  }
  await app.close();
});
