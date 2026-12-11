import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');

test('orders across shops, linked to the buyer chat, with product lookup', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');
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
