import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');

async function launch(userData: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');
  return { app, page };
}

async function findPage(app: ElectronApplication, testId: string): Promise<Page> {
  for (const p of app.context().pages()) {
    if ((await p.locator(`[data-testid="${testId}"]`).count()) > 0) return p;
  }
  throw new Error(`no page with ${testId}`);
}

test('add a fake shop, survive a restart, then remove it', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));

  // 1. add
  let { app, page } = await launch(userData);
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await expect(page.getByText('Chọn một shop bên trái để mở Kênh Người Bán.')).toHaveCount(0);
  await page.screenshot({ path: path.join(shotsDir, '1-shop-added.png') });

  // the shop's own (native) view loaded the fake seller center
  await expect
    .poll(async () => {
      for (const p of app.context().pages()) {
        if ((await p.locator('[data-testid="fake-seller-center"]').count()) > 0) return true;
      }
      return false;
    })
    .toBe(true);

  // the toolbar drives the shop page like a browser tab: follow a link, then go back
  const shopPage = await findPage(app, 'fake-seller-center');
  await shopPage.getByTestId('link-orders').click();
  await expect(shopPage.getByTestId('fake-orders')).toBeVisible();
  await expect(page.getByTestId('nav-address')).toHaveValue('fake-seller://center/orders.html');
  await page.getByTestId('nav-back').click();
  await expect(shopPage.getByTestId('fake-seller-center')).toBeVisible();
  await expect(page.getByTestId('nav-forward')).toBeEnabled();
  await page.screenshot({ path: path.join(shotsDir, '1b-toolbar.png') });

  // duplicate name is rejected with the Vietnamese message
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByText('Tên shop đã tồn tại trên sàn này')).toBeVisible();
  await page.getByRole('button', { name: 'Hủy' }).click();
  await app.close();

  // 2. restart with the same userData: the shop is still there (Review Focus 4)
  ({ app, page } = await launch(userData));
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();

  // 3. remove it from Settings
  await page.getByTestId('tab-settings').click();
  await page.getByTestId('remove-Shop thử').click();
  await page.getByTestId('confirm-remove').click();
  await expect(page.getByTestId('shop-item-Shop thử')).toHaveCount(0);
  await page.screenshot({ path: path.join(shotsDir, '2-shop-removed.png') });
  await app.close();
});
