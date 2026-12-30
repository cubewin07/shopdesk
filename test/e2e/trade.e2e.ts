import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test } from './launch';

const shots = path.join(root, 'test-results', 'trade');

test('goods bought, sold on credit, counted and paid for', async ({ launch }) => {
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
  const lists = { 'Giá bán lẻ': 199_000, 'Giá bán sỉ': 150_000, 'Giá đại lý': 140_000, 'Giá tỉnh': 145_000 };
  const goods = ['Chảo chống dính đáy từ 24cm', 'Nồi inox 3 đáy quai đúc 20cm', 'Quánh sữa phủ gốm 16cm'].map((name, i) => ({ sku: `HANG${i}`, barcode: `89350000${i}`, name, unit: 'Cái', cost: 80_000, prices: lists, sellable: 20, onHand: 20 }));
  const parties = [
    { kind: 'supplier', code: 'NCC1', name: 'Xưởng nhôm Bình Minh', phone: '0900000001', debt: 12_500_000 },
    { kind: 'customer', code: 'KH1', name: 'Đại lý Hà Anh', phone: '0900000002', address: '12 Phố Mẫu, Hà Nội', debt: 3_000_000 },
  ];
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'chuyen-kho-')), 'chuyen-kho.json');
  writeFileSync(file, JSON.stringify({ format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: new Date().toISOString(), goods, parties, links: [] }));
  // The slip opens in Preview for real; here it only has to be made.
  await app.evaluate(({ dialog, shell }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
    shell.openPath = async (f) => {
      (globalThis as { opened?: string }).opened = f;
      return '';
    };
  }, file);

  await page.getByTestId('tab-overview').click();
  await page.getByTestId('part-purchases').click();
  await shot('1-needs-stock');
  await page.getByTestId('needs-stock').getByRole('button').click();
  await page.getByTestId('transfer-choose').click();
  await expect(page.getByTestId('transfer-dialog')).toContainText('12.500.000');
  await page.getByTestId('transfer-run').click();
  await expect(page.getByTestId('stock-goods-row')).toHaveCount(3);

  await page.getByTestId('part-purchases').click();
  await page.getByTestId('purchase-add').click();
  await page.getByRole('combobox', { name: 'Nhà cung cấp' }).selectOption({ label: 'Xưởng nhôm Bình Minh' });
  await page.getByRole('combobox', { name: 'Thêm hàng' }).fill('893500000');
  await page.keyboard.press('Enter');
  await page.getByLabel('Số lượng Chảo').fill('10');
  await page.getByLabel('Giá Chảo').fill('100k');
  await page.getByLabel('Chi phí nhập khác').fill('100k');
  await shot('2-purchase');
  await page.getByRole('button', { name: 'Lưu phiếu' }).click();
  await page.getByRole('button', { name: 'Nhập kho' }).click();
  await page.getByLabel('Trả ngay').fill('400k');
  await shot('3-receive');
  await page.getByTestId('receive-dialog').getByRole('button', { name: 'Nhập kho' }).click();
  await expect(page.getByTestId('purchase-drawer')).toContainText('Đã nhập');
  await shot('4-received');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Nhà cung cấp' }).click();
  await expect(page.getByTestId('party-row')).toContainText('13.100.000');
  await page.getByRole('button', { name: /Xưởng nhôm/ }).click();
  await expect(page.getByTestId('party-entries').getByRole('listitem')).toHaveCount(3);
  await shot('5-supplier');
  await page.keyboard.press('Escape');

  await page.getByTestId('part-wholesale').click();
  await page.getByTestId('wholesale-add').click();
  await page.getByRole('combobox', { name: 'Khách hàng' }).selectOption({ index: 1 });
  await page.getByRole('combobox', { name: 'Bảng giá' }).selectOption({ label: 'Giá bán sỉ' });
  await page.getByRole('combobox', { name: 'Thêm hàng' }).fill('nồi inox');
  await page.keyboard.press('Enter');
  await page.getByLabel('Số lượng Nồi').fill('4');
  await page.getByRole('combobox', { name: 'Thuế VAT' }).selectOption('8');
  await page.getByLabel('Khách trả ngay').fill('200k');
  await page.getByLabel(/^Chưa giao/).check();
  await shot('6-wholesale');
  await page.getByTestId('wholesale-dialog').getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByTestId('sale-drawer')).toContainText('648.000');
  await shot('7-sale');
  await page.getByRole('button', { name: 'In phiếu giao' }).click();
  await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened)).toMatch(/phieu-giao-CH0001\.pdf$/);
  await page.getByRole('button', { name: 'Đã giao hàng' }).click();
  await expect(page.getByRole('button', { name: 'Đã giao hàng' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wholesale-row')).toContainText('Đã giao');
  await page.getByRole('radio', { name: 'Khách hàng' }).click();
  await expect(page.getByTestId('party-row')).toContainText('3.448.000');
  await page.getByRole('radio', { name: 'Bảng giá' }).click();
  await shot('8-prices');

  await page.keyboard.press('Meta+0');
  await page.getByRole('radio', { name: 'Sổ quỹ' }).click();
  await expect(page.getByTestId('balance-cash')).toContainText('Tiền mặt');
  await page.getByTestId('balance-bank').getByRole('button').click();
  await page.getByLabel('Đang có').fill('50tr');
  await page.getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByTestId('balance-bank')).toContainText('50.000.000');
  await shot('9-cash');

  await page.getByTestId('part-stock').click();
  await page.getByRole('radio', { name: 'Kiểm kho' }).click();
  await page.getByTestId('count-start').click();
  await page.getByRole('combobox', { name: 'Thêm hàng đã đếm' }).fill('HANG1');
  await page.keyboard.press('Enter');
  await page.getByLabel('Số đếm được của Nồi').fill('15');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('count-row')).toContainText('−1');
  await shot('10-count');
  await page.getByTestId('count-finish').click();
  await page.getByTestId('count-finish-dialog').getByRole('button', { name: 'Chốt phiếu' }).click();
  await expect(page.getByText('1 mã, lệch 1')).toBeVisible();
  await page.getByRole('radio', { name: 'Hàng hoàn' }).click();
  await shot('11-returns');
});
