import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeXlsx, type OutCell } from '../../src/core/sheet/write-xlsx';
import { expect, root, test, type ElectronApplication, type Page } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');
const DAY = 86_400_000;
/** `days` days ago in Vietnam, as Shopee writes it. */
const at = (days: number, time = '09:30') => `${new Date(Date.now() - days * DAY + 7 * 3_600_000).toISOString().slice(0, 10)} ${time}`;

const file = (name: string, headers: string[], rows: OutCell[][], dir: string) => {
  const p = path.join(dir, name);
  writeFileSync(p, writeXlsx([{ name: 'orders', columns: headers.map((header) => ({ header, format: 'text' as const })), rows }]));
  return p;
};
/** Answers the system's file dialog, which a test can't reach. */
const willChoose = (app: ElectronApplication, p: string) =>
  app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as unknown as typeof dialog.showOpenDialog;
  }, p);
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && [...document.querySelectorAll('main, [data-testid="money"]')].every((e) => e.scrollWidth <= e.clientWidth + 1));

test('files of orders and payouts are looked at first, then imported', async ({ launch }) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-import-'));
  const { app, page } = await launch();
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Bếp Nhà A');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  const HEAD = ['Mã đơn hàng', 'Ngày đặt hàng', 'Tình trạng xử lý', 'Mã vận đơn', 'Đơn Vị Vận Chuyển', 'SKU phân loại hàng', 'Tên sản phẩm', 'Tên phân loại hàng', 'Số lượng', 'Tổng giá trị đơn hàng (VND)', 'Người Mua', 'Ghi chú'];
  const row = (id: string, when: string, status: string, name: string, total: string): OutCell[] => [id, when, status, '', 'Giao nhanh', 'CVD-24', name, '24cm', '1', total, 'nguoimua1', ''];
  const orders = file(
    'don-hang-thang-nay.xlsx',
    HEAD,
    [
      row('26120501', at(6), 'Hoàn thành', 'Chảo vân đá chống dính dùng được bếp từ', '199.000'),
      row('26120501', at(6), 'Hoàn thành', 'Nồi inox 3 đáy 18cm', '199.000'),
      row('26120502', at(5), 'Đã hủy', 'Nồi inox 3 đáy 18cm', ''),
      row('26120503', at(4), 'Đang giao', 'Bộ dao 5 món', '289.000'),
      row('26120504', at(3), 'Đang giao', 'Bộ dao 5 món', 'chưa rõ'),
    ],
    dir,
  );

  // 1. nothing imported yet; the file is chosen in the system's dialog
  await page.getByTestId('tab-money').click();
  await page.getByRole('radio', { name: 'Nhập file' }).click();
  await expect(page.getByText('Chưa nhập file nào.')).toBeVisible();
  await page.screenshot({ path: path.join(shotsDir, 'import-1-empty.png') });
  await willChoose(app, orders);
  await page.getByTestId('import-choose').click();

  // 2. a column nobody knows is asked for, and chosen by hand
  await expect(page.getByTestId('import-file-name')).toBeFocused();
  await page.getByRole('radio', { name: 'Đơn hàng' }).click();
  await expect(page.getByTestId('import-missing')).toContainText('trạng thái đơn');
  await page.screenshot({ path: path.join(shotsDir, 'import-2-missing.png') });
  await page.getByRole('combobox', { name: 'Cột Tình trạng xử lý là gì' }).selectOption('status');

  // 3. what will come in, and what won't
  await expect(page.getByTestId('import-summary')).toContainText('Sẽ thêm 3 đơn');
  await expect(page.getByTestId('import-skipped')).toContainText('Dòng 6không đọc được số tiền: chưa rõ');
  await page.screenshot({ path: path.join(shotsDir, 'import-3-preview.png'), fullPage: true });
  for (const [width, height] of [[1440, 900], [1040, 640]] as const) {
    await page.setViewportSize({ width, height });
    expect(await noSidewaysScroll(page), `${width}`).toBe(true);
    await page.screenshot({ path: path.join(shotsDir, `import-3-preview-${width}.png`) });
  }
  await page.setViewportSize({ width: 1400, height: 872 });
  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-result')).toContainText('Đã thêm 3 đơn');
  await expect(page.getByTestId('import-record')).toContainText('3 mới, 0 đã có, 1 bỏ qua');
  await page.screenshot({ path: path.join(shotsDir, 'import-4-done.png') });

  // 4. a dropped file goes the same way; the chosen column is remembered and nothing comes in twice
  await page.getByTestId('import-another').click();
  const bytes = readFileSync(orders).toString('base64');
  const data = await page.evaluateHandle((b64) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'keo-tha.xlsx'));
    return dt;
  }, bytes);
  await page.getByTestId('import-drop').dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByTestId('import-file-name')).toHaveText('keo-tha.xlsx');
  await expect(page.getByTestId('import-summary')).toContainText('File này không có gì mới');
  await page.getByTestId('import-another').click();

  // 5. a payout file
  await willChoose(
    app,
    file('tien-ve.xlsx', ['Mã đơn hàng', 'Ngày hoàn thành thanh toán', 'Phí cố định', 'Phí thanh toán', 'Tổng tiền đã thanh toán'], [['26120501', at(2).slice(0, 10), '-10.000', '-5.000', '184.000']], dir),
  );
  await page.getByTestId('import-choose').click();
  await page.getByRole('radio', { name: 'Tiền sàn trả' }).click();
  await expect(page.getByTestId('import-summary')).toContainText('Sẽ thêm 1 khoản');
  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-result')).toContainText('Đã thêm 1 khoản');

  // 6. the orders are in Đơn hàng, and both imports in Nhật ký
  await page.getByTestId('tab-orders').click();
  await expect(page.getByTestId('order-26120501')).toContainText('Hoàn thành');
  await expect(page.getByTestId('order-26120502')).toContainText('Đã hủy');
  await expect(page.getByTestId('order-26120504')).toHaveCount(0);
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('Đơn hàng: 3 mới, 0 đã có, 1 bỏ qua · don-hang-thang-nay.xlsx')).toBeVisible();
  await page.screenshot({ path: path.join(shotsDir, 'import-5-activity.png') });
  await app.close();
  rmSync(dir, { recursive: true });
});
