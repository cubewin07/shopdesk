import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readSheets } from '../../src/core/sheet/read';
import { expect, root, test, type ElectronApplication, type Page } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');
const LISTS = [
  { tab: 'tab-orders', button: 'export-orders', name: /don-hang-[\d-]+\.xlsx/, sheet: 'Đơn hàng' },
  { tab: 'tab-reviews', button: 'export-reviews', name: /danh-gia-[\d-]+\.xlsx/, sheet: 'Đánh giá' },
  { tab: 'part-money', button: 'export-costs', name: /chi-phi-.+\.xlsx/, sheet: 'Chi phí' },
] as const;

/** Answers the system's save dialog, which a test can't reach: into `dir`, under the suggested name; or it is closed. */
const willSave = (app: ElectronApplication, dir: string | null) =>
  app.evaluate(({ dialog }, to) => {
    dialog.showSaveDialog = (async (_w: unknown, o: { defaultPath: string }) => ({ canceled: to === null, filePath: to === null ? '' : `${to}/${o.defaultPath.split('/').at(-1)}` })) as unknown as typeof dialog.showSaveDialog;
  }, dir);
/** Presses the button and waits until its own file is said to be saved; gives the file's name back. */
async function saved(page: Page, button: string, name: RegExp): Promise<string> {
  await page.getByTestId(button).click();
  const said = page.getByText(new RegExp(`^Đã lưu ${name.source}$`));
  await expect(said).toBeVisible();
  await expect(page.getByTestId(button)).toBeEnabled();
  return (await said.innerText()).replace('Đã lưu ', '');
}

test('the report and every list are saved where the owner says, and hold what the page shows', async ({ launch }) => {
  mkdirSync(shotsDir, { recursive: true });
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-export-'));
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1' });
  page.setDefaultTimeout(8_000);
  for (const name of ['Bếp Xinh', 'Kho nồi chảo']) {
    await page.getByTestId('add-shop').click();
    await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
    await page.getByLabel('Tên shop').fill(name);
    await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
    await expect(page.getByTestId(`shop-item-${name}`)).toBeVisible();
  }
  await page.getByTestId('tab-overview').click();
  await page.getByRole('radio', { name: 'Tháng này' }).click();
  await expect(page.getByTestId('overview-revenue')).toContainText('₫');

  // 1. a closed dialog leaves no file and says nothing
  await willSave(app, null);
  await page.getByTestId('export-report-pdf').click();
  await expect(page.getByTestId('export-report-pdf')).toBeEnabled();
  await expect(page.getByText('Đã lưu')).toHaveCount(0);

  // 2. the report, to print and to go on working with
  await willSave(app, dir);
  const pdf = await saved(page, 'export-report-pdf', /bao-cao-\d{4}-\d{2}-01.*\.pdf/);
  await page.screenshot({ path: path.join(shotsDir, 'export-1-overview.png') });
  const printed = readFileSync(path.join(dir, pdf));
  expect(printed.subarray(0, 5).toString()).toBe('%PDF-');
  // The app's own fonts are in the file, so Vietnamese looks right on any computer.
  expect(printed.includes('BeVietnamPro')).toBe(true);
  const xlsx = await saved(page, 'export-report-xlsx', /bao-cao-.+\.xlsx/);
  const report = Object.fromEntries(readSheets(readFileSync(path.join(dir, xlsx))).map((s) => [s.name, s.rows.map((r) => r.cells)]));
  const revenue = Number((await page.getByTestId('overview-revenue').innerText()).replace(/\D/g, ''));
  expect(report['Số liệu chính']!.find((r) => r[0] === 'Doanh thu')![1]).toBe(revenue);

  // 3. the lists
  for (const { tab, button, name, sheet } of LISTS) {
    if (tab === 'part-money') await page.getByTestId('tab-overview').click();
    await page.getByTestId(tab).click();
    const file = await saved(page, button, name);
    expect(readSheets(readFileSync(path.join(dir, file))).map((s) => s.name)).toContain(sheet);
    await page.screenshot({ path: path.join(shotsDir, `export-2-${button}.png`) });
  }

  // 4. Nhật ký says which files were taken out
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('Xuất file')).toHaveCount(5);
  await page.screenshot({ path: path.join(shotsDir, 'export-3-activity.png') });
  expect(existsSync(path.join(dir, pdf))).toBe(true);
  await app.close();
  if (process.env['KEEP_EXPORTS']) console.log(dir);
  else rmSync(dir, { recursive: true, force: true });
});
