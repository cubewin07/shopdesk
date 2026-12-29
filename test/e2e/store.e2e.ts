import path from 'node:path';
import { expect, root, test, type Page } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');
/** Once whatever slides in has stopped. */
const shot = async (page: Page, name: string) => {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  await page.screenshot({ path: path.join(shotsDir, `store-${name}.png`) });
};
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('main, [role="dialog"], [role="dialog"] > div')].every((e) => e.scrollWidth <= e.clientWidth + 1));

test('sales over the counter are recorded, corrected and cancelled, and count in Tổng quan', async ({ launch }) => {
  const { page } = await launch();
  page.setDefaultTimeout(8_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Bếp Nhà A');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  // 1. two products, one of them nobody knew yet
  await page.getByTestId('tab-orders').click();
  await page.keyboard.press('Meta+n');
  const dialog = page.getByTestId('sale-dialog');
  const find = dialog.getByRole('combobox', { name: 'Sản phẩm' });
  await expect(find).toBeFocused();
  // what an online shop sells is known, with its price
  await page.keyboard.type('chao van da 28');
  await page.keyboard.press('Enter');
  const pan = 'CHẢO CHỐNG DÍNH VÂN ĐÁ (28cm)';
  await expect(dialog.getByLabel(`Giá một cái ${pan}`)).toHaveValue('249000');
  await expect(find).toBeFocused();
  await page.keyboard.type('Nắp kính 28cm');
  await page.keyboard.press('Enter');
  await expect(dialog.getByLabel('Giá một cái Nắp kính 28cm')).toBeFocused();
  await page.keyboard.type('45k');
  await dialog.getByLabel('Số lượng Nắp kính 28cm').fill('2');
  await dialog.getByLabel('Giảm giá').fill('9k');
  await expect(page.getByTestId('sale-total')).toContainText('330.000');
  await shot(page, '1-sale');
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1040, height: 640 });
  await shot(page, '1-sale-small');
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('Meta+Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('order-CH0001')).toContainText('330.000');
  await shot(page, '2-orders');

  // 2. what is on the shelves; the next sale takes from it
  await page.getByTestId('store-stock-open').click();
  const stock = page.getByTestId('store-stock');
  await stock.getByRole('combobox').fill('nap kinh');
  await expect(stock.getByRole('option').first()).toContainText('Nắp kính 28cm');
  await stock.getByRole('combobox').press('Enter');
  await stock.getByLabel('Số đang có của Nắp kính 28cm').fill('6');
  await stock.getByLabel('Số đang có của Nắp kính 28cm').press('Enter');
  await expect(stock.getByLabel('Số đang có của Nắp kính 28cm')).toHaveValue('6');
  await shot(page, '3-stock');
  await page.keyboard.press('Escape');
  await expect(stock).toHaveCount(0);

  await page.getByTestId('store-sale-open').click();
  await find.fill('nap');
  await expect(dialog.getByRole('option').first()).toContainText('còn 6');
  await shot(page, '4-suggestions');
  await find.press('Enter');
  await page.keyboard.press('Meta+Enter');
  await expect(page.getByTestId('order-CH0002')).toContainText('45.000');

  // 3. corrected, then cancelled
  await page.getByTestId('order-CH0002').click();
  const drawer = page.getByTestId('sale-drawer');
  await drawer.getByRole('button', { name: 'Sửa đơn' }).click();
  await dialog.getByLabel('Số lượng Nắp kính 28cm').fill('3');
  await dialog.getByRole('radio', { name: 'Chuyển khoản' }).click();
  await dialog.getByRole('button', { name: 'Lưu đơn' }).click();
  await expect(drawer).toContainText('135.000');
  await shot(page, '5-drawer');
  await drawer.getByRole('button', { name: 'Hủy đơn' }).click();
  await shot(page, '6-cancel');
  await page.getByTestId('sale-cancel-confirm').click();
  await expect(drawer).toContainText('Đơn này đã hủy');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('order-CH0002')).toContainText('Đã hủy');

  // 4. Tổng quan counts the one that stands; the store's row opens the store's orders
  await page.getByTestId('tab-overview').click();
  await expect(page.getByTestId('overview-shop-Tại cửa hàng')).toContainText('330.000');
  await shot(page, '7-overview');
  await page.getByTestId('overview-shop-Tại cửa hàng').getByRole('button').click();
  await expect(page.getByTestId('order-CH0001')).toBeVisible();

  // 5. Nhật ký has every step
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('CH0001: 330.000 ₫')).toBeVisible();
  await shot(page, '8-activity');
});
