import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test, type ElectronApplication, type Launch, type Page } from './launch';

async function findPage(app: ElectronApplication, testId: string): Promise<Page> {
  await expect.poll(async () => {
    for (const p of app.context().pages()) if ((await p.locator(`[data-testid="${testId}"]`).count()) > 0) return true;
    return false;
  }).toBe(true);
  for (const p of app.context().pages()) if ((await p.locator(`[data-testid="${testId}"]`).count()) > 0) return p;
  throw new Error(`no page with ${testId}`);
}

async function launchWithFakeShop(launch: Launch) {
  const downloads = mkdtempSync(path.join(tmpdir(), 'shopdesk-dl-'));
  const { app, page, userData } = await launch({ SHOPDESK_DOWNLOAD_DIR: downloads });
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  const shopPage = await findPage(app, 'fake-seller-center');
  return { app, page, shopPage, downloads, userData };
}

test('pop-ups and new-tab links open in shop windows and close with the shop', async ({ launch }) => {
  const { app, page, shopPage } = await launchWithFakeShop(launch);

  // target=_blank: a new window on the same session; the workspace keeps its page
  await shopPage.getByTestId('link-order-newtab').click();
  const orders = await findPage(app, 'fake-orders');
  expect(orders).not.toBe(shopPage);
  await expect(shopPage.getByTestId('fake-seller-center')).toBeVisible();

  // a pop-up written by its opener (label printing, login flows)
  await shopPage.getByTestId('btn-popup-label').click();
  await expect
    .poll(async () => {
      for (const w of app.windows()) if ((await w.innerText('body').catch(() => null))?.trim() === 'Nhãn #2781') return w.title();
      return null;
    })
    .toBe('Phiếu giao hàng');
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()).sort())).toEqual(
    ['ShopDesk', 'Shop thử — Phiếu giao hàng', 'Shop thử — Đơn hàng (thử nghiệm)'].sort(),
  );

  // removing the shop closes its windows
  await page.bringToFront();
  await page.getByTestId('tab-settings').click();
  await page.getByTestId('remove-Shop thử').click();
  await page.getByTestId('confirm-remove').click();
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await app.close();
});

test('downloads go to the downloads folder without overwriting, with a notice', async ({ launch }) => {
  const { app, page, shopPage, downloads } = await launchWithFakeShop(launch);
  await shopPage.getByTestId('link-export').click();
  await expect(page.getByTestId('download-toast')).toContainText('Đã tải xuống “export.csv”');
  await shopPage.getByTestId('link-export').click();
  await expect(page.getByTestId('download-toast')).toContainText('Đã tải xuống “export (1).csv”');
  expect(existsSync(path.join(downloads, 'export.csv'))).toBe(true);
  expect(readFileSync(path.join(downloads, 'export (1).csv'), 'utf8')).toContain('2781');
  await expect(shopPage.getByTestId('fake-seller-center')).toBeVisible(); // the page stayed put
  await page.screenshot({ path: path.join(root, 'test-results', 'screens', '5-download.png'), animations: 'disabled' });
  await app.close();
});

test('the Trang menu goes back on the shop page (⌘[)', async ({ launch }) => {
  const { app, page, shopPage } = await launchWithFakeShop(launch);
  await shopPage.getByTestId('link-orders').click();
  await expect(shopPage.getByTestId('fake-orders')).toBeVisible();
  await page.bringToFront();
  await app.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()!.items.flatMap((m) => m.submenu?.items ?? []).find((i) => i.accelerator === 'CmdOrCtrl+[');
    item!.click();
  });
  await expect(shopPage.getByTestId('fake-seller-center')).toBeVisible();
  await app.close();
});

test('a shop opens again on the page it was on, and never stays blank', async ({ launch }) => {
  const { app, page, userData } = await launch();
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  const shopPage = await findPage(app, 'fake-seller-center');
  await shopPage.getByTestId('link-orders').click();
  await expect(shopPage.getByTestId('fake-orders')).toBeVisible();
  await app.close();

  const again = await launch({}, userData);
  const reopened = await findPage(again.app, 'fake-orders');

  // The site itself blanks the page: ShopDesk goes to the seller page instead.
  await reopened.evaluate(() => void (location.href = 'about:blank')).catch(() => undefined);
  await findPage(again.app, 'fake-seller-center');
  await again.app.close();
});

test('a last page that no longer opens leaves no empty address: the seller page opens by itself', async ({ launch }) => {
  const { app, userData, downloads } = await launchWithFakeShop(launch);
  await app.close();
  // An address that only downloads: the page itself never arrives.
  execFileSync('sqlite3', [path.join(userData, 'shopdesk.sqlite'), "UPDATE shops SET last_page = 'fake-seller://center/export.csv'"]);

  const again = await launch({ SHOPDESK_DOWNLOAD_DIR: downloads }, userData);
  await again.page.getByTestId('shop-item-Shop thử').click(); // at once, as the owner does
  await findPage(again.app, 'fake-seller-center');
  await expect(again.page.getByTestId('nav-address')).toHaveValue('fake-seller://center/');
  await again.app.close();
});
