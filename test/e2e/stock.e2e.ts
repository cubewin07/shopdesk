import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test } from './launch';

const shots = path.join(root, 'test-results', 'stock');

test('a stock opened from a file, sold from, linked and recounted', async ({ launch }) => {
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
  const orders = await page.evaluate(() => window.shopdesk.orders.list({}));
  const sold = [...new Map(orders.flatMap((o) => o.items.map((i) => [`${i.name}|${i.variant ?? ''}`, { shopId: o.shopId, name: i.name, variant: i.variant ?? '' }] as const))).values()];
  expect(sold.length).toBeGreaterThan(1);
  const names = ['Chảo chống dính đáy từ 24cm', 'Nồi inox 3 đáy quai đúc 20cm', 'Quánh sữa phủ gốm 16cm', 'Vung kính cường lực 26cm'];
  const goods = [
    ...names.map((name, i) => ({ sku: `HANG${i}`, barcode: `89350000${i}`, name, unit: 'Cái', cost: 80_000 + i * 5000, prices: { 'Giá bán lẻ': 199_000 + i * 10_000, 'Giá sỉ': 150_000 }, sellable: [120, 2, 0, 140][i]!, onHand: [120, 2, 0, 140][i]! })),
    { sku: 'BO1', name: 'Bộ nồi chảo 2 món', parts: [{ sku: 'HANG0', quantity: 1 }, { sku: 'HANG1', quantity: 1 }], prices: { 'Giá bán lẻ': 399_000 }, sellable: 2, onHand: 2 },
  ];
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'chuyen-kho-')), 'chuyen-kho.json');
  // The earliest sold product is linked; the others show up as unknown.
  writeFileSync(file, JSON.stringify({ format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: new Date(Date.now() - 90 * 86_400_000).toISOString(), goods, links: [{ ...sold[0], sku: 'HANG0' }] }));
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
  }, file);

  await page.getByTestId('tab-overview').click();
  await page.getByTestId('part-stock').click();
  await shot('1-closed');
  await page.getByTestId('transfer-choose').click();
  await expect(page.getByTestId('transfer-dialog')).toContainText('5, trong đó 1 combo');
  await shot('2-preview');
  await page.getByTestId('transfer-run').click();
  await expect(page.getByTestId('stock-goods-row')).toHaveCount(5);
  await shot('3-goods');

  await page.getByRole('radio', { name: /^Liên kết/ }).click();
  await expect(page.getByTestId('unknown-listing')).not.toHaveCount(0);
  await shot('4-links');
  const before = await page.getByTestId('unknown-listing').count();
  await page.getByTestId('unknown-listing').first().getByRole('button', { name: /mã .*cho /i }).click();
  await page.getByTestId('unknown-listing').first().getByRole('combobox').fill('893500003');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('unknown-listing')).toHaveCount(before - 1);

  await page.getByRole('radio', { name: /^Cần sửa/ }).click();
  await shot('5-listings');

  await page.getByRole('radio', { name: 'Tồn kho' }).click();
  await page.getByRole('button', { name: /Vung kính/ }).click();
  await expect(page.getByTestId('stock-history')).toContainText('Đơn hàng');
  await page.getByLabel('Trên kệ có').fill('100');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('goods-drawer').getByRole('status')).toContainText('Đã lưu');
  await shot('6-drawer');
  await page.getByTestId('goods-drawer').getByRole('button', { name: 'Sửa', exact: true }).click();
  await shot('7-dialog');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('part-today').click();
  await expect(page.getByTestId('todo-notFromStock')).toBeVisible();
  await shot('8-today');
});
