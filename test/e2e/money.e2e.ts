import path from 'node:path';
import { expect, root, test } from './launch';

const shots = path.join(root, 'test-results', 'money');

test('cost prices typed down the list, a cost added and changed, and all of it in Nhật ký', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1' });
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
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

  // 1. Giá vốn: type, Enter, type, Enter
  await page.getByTestId('tab-money').click();
  await page.getByRole('radio', { name: 'Giá vốn' }).click();
  await expect(page.getByTestId('cost-prices-summary')).toContainText('chưa tính được lãi');
  await shot('1-cost-prices');
  const rows = page.getByTestId('missing-price');
  await rows.first().getByRole('textbox').focus();
  await page.keyboard.type('80k');
  await page.keyboard.press('Enter');
  await page.keyboard.type('95.000');
  await page.keyboard.press('Enter');
  await expect(rows.nth(0)).toContainText('Đã lưu 80.000 ₫');
  await expect(rows.nth(1)).toContainText('Đã lưu 95.000 ₫');
  await expect(rows.nth(2).getByRole('textbox')).toBeFocused();
  await page.keyboard.type('95');
  await page.keyboard.press('Enter');
  await expect(rows.nth(2)).toContainText('gõ 95k');
  await shot('2-cost-prices-typed');
  await page.keyboard.press('Escape');
  await rows.first().getByRole('button').click();
  await expect(page.getByTestId('price-history')).toHaveCount(1);
  await shot('3-cost-price-drawer');
  await page.keyboard.press('Escape');

  // 2. Chi phí
  await page.getByRole('radio', { name: 'Chi phí' }).click();
  await shot('4-costs-empty');
  await page.getByTestId('cost-add').click();
  const dialog = page.getByTestId('cost-dialog');
  await dialog.getByLabel('Số tiền').fill('1,2tr');
  await dialog.getByLabel('Thuộc về').selectOption({ label: 'Shop thử' });
  await shot('5-cost-dialog');
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByTestId('cost-add').click();
  await dialog.getByLabel('Loại').selectOption({ label: 'Mặt bằng' });
  await dialog.getByLabel('Số tiền').fill('7.000.000');
  await dialog.getByLabel('Số tiền').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('cost-row')).toHaveCount(2);
  await expect(page.getByTestId('costs-ads')).toContainText('doanh thu');
  await shot('6-costs');
  await page.getByRole('button', { name: /^Sửa Quảng cáo/ }).click();
  await dialog.getByLabel('Số tiền').fill('1,5tr');
  await dialog.getByLabel('Số tiền').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('cost-kind-ads')).toContainText('1.500.000 ₫');

  // 3. Nhật ký has the old and the new value
  await page.getByRole('button', { name: 'Mục khác' }).click();
  await page.getByTestId('tab-activity').click();
  await page.getByTestId('activity-filter-money').click();
  await expect(page.getByText(/^Shop thử · 1\.200\.000 ₫ → 1\.500\.000 ₫ · Quảng cáo/)).toBeVisible();
  await expect(page.getByText(/^chưa có → 80\.000 ₫ · cho mọi đơn từ trước tới nay · /)).toBeVisible();
  await shot('7-activity');
  await app.close();
});
