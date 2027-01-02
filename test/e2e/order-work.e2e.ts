import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, root, test } from './launch';

const shots = path.join(root, 'test-results', 'order-work');

test('orders are ticked, gathered from a list and marked; an order says how far it is', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1', SHOPDESK_DEMO_RETURNS: '1' });
  const shot = async (name: string) => {
    for (const [width, height] of [[1440, 900], [1040, 640]] as const) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX)).length), `${name} scrolls sideways at ${width}`).toBe(0);
      await page.screenshot({ path: path.join(shots, `${name}-${width}.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  for (const name of ['Bếp Minh Phát', 'Bếp Hai']) {
    await page.getByTestId('add-shop').click();
    await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
    await page.getByLabel('Tên shop').fill(name);
    await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
    await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  }

  // 1. a stock with one of the sold products linked, and too few of it
  await page.getByTestId('tab-orders').click();
  await expect(page.getByTestId('status-money-to_ship')).toBeVisible();
  const orders = await page.evaluate(() => window.shopdesk.orders.list({ limit: 500 }));
  const waiting = orders.filter((o) => o.status === 'to_ship');
  expect(waiting.length).toBeGreaterThan(2);
  const item = waiting[0]!.items[0]!;
  const links = [...new Set(orders.map((o) => o.shopId))].map((shopId) => ({ shopId, name: item.name, variant: item.variant ?? '', sku: 'HANG0' }));
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'chuyen-kho-')), 'chuyen-kho.json');
  writeFileSync(file, JSON.stringify({ format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: new Date(Date.now() - 20 * 86_400_000).toISOString(), goods: [{ sku: 'HANG0', name: `${item.name} (kho)`, prices: {}, sellable: 0, onHand: 0 }], links }));
  await app.evaluate(({ dialog, shell }, p) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as typeof dialog.showOpenDialog;
    shell.openPath = async (f) => {
      (globalThis as { opened?: string }).opened = f;
      return '';
    };
  }, file);
  await page.getByTestId('tab-overview').click();
  await page.getByTestId('part-stock').click();
  await page.getByTestId('transfer-choose').click();
  await page.getByTestId('transfer-run').click();
  await expect(page.getByTestId('stock-goods-row')).toHaveCount(1);
  await page.getByRole('radio', { name: /^Liên kết/ }).click();
  await expect(page.getByTestId('linked-share')).toHaveCount(2);
  await shot('1-linked');
  await page.getByRole('radio', { name: 'Hàng hoàn' }).click();
  await expect(page.getByTestId('return-figures')).toBeVisible();
  await shot('2-returns');

  // 2. tick every order to ship, see what to take, print it
  await page.getByTestId('tab-orders').click();
  await shot('3-orders');
  await page.getByTestId('status-chip-to_ship').click();
  await expect(page.getByTestId(`order-${waiting[0]!.platformOrderId}`)).toBeVisible();
  await page.getByRole('checkbox', { name: 'Chọn mọi đơn đang hiện' }).check();
  await expect(page.getByTestId('orders-prep').getByRole('status')).toHaveText(`Đã chọn ${waiting.length} đơn`);
  await shot('4-ticked');
  // In the smallest window nothing may lie over the buttons.
  await page.setViewportSize({ width: 1040, height: 640 });
  await page.getByTestId('orders-pick').click({ trial: true, timeout: 3000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('orders-pick').click();
  const dialog = page.getByTestId('pick-dialog');
  await expect(dialog.getByTestId('pick-line').first()).toContainText('(kho)');
  await expect(dialog).toContainText(`cho ${waiting.length} đơn`);
  await shot('5-list');
  await dialog.getByTestId('pick-print').click();
  const opened = () => app.evaluate(() => (globalThis as { opened?: string }).opened ?? '');
  await expect.poll(opened, { timeout: 20_000 }).toMatch(/danh-sach-lay-hang-.*\.pdf$/);
  expect(existsSync(await opened())).toBe(true);
  await app.evaluate((_electron, to) => (process.getBuiltinModule('node:fs') as typeof import('node:fs')).copyFileSync((globalThis as { opened?: string }).opened!, to), path.join(shots, 'list.pdf'));

  // 3. mark them, undo, and mark one
  await dialog.getByRole('button', { name: 'Đánh dấu đã soạn' }).click();
  await expect(page.getByRole('radio', { name: `Đã soạn ${waiting.length}` })).toBeVisible();
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect(page.getByRole('radio', { name: 'Đã soạn 0' })).toBeVisible();
  await page.getByRole('checkbox', { name: `Chọn đơn ${waiting[0]!.platformOrderId}` }).check();
  await page.getByRole('button', { name: 'Đánh dấu đã soạn' }).click();
  await expect(page.getByTestId(`order-${waiting[0]!.platformOrderId}`)).toContainText('Đã soạn');
  await shot('6-marked');

  // 4. the filters are still there after another page
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('tab-orders').click();
  await expect(page.getByTestId('status-chip-to_ship')).toHaveAttribute('aria-pressed', 'true');

  // 5. an order says how far it is, and leads to Theo dõi đơn
  await page.getByTestId(`order-${waiting[0]!.platformOrderId}`).click();
  await expect(page.getByTestId('order-story')).toContainText('Đang giữ');
  await shot('7-story-waiting');
  await page.keyboard.press('Escape');
  await page.getByTestId('orders-clear').click();
  await page.getByTestId('status-chip-return_refund').click();
  await page.locator('tbody tr').first().click();
  await expect(page.getByTestId('step-returned')).toBeVisible();
  await shot('8-story-returned');
  await page.getByTestId('order-story').getByRole('button', { name: 'Xem chi tiết' }).first().click();
  await expect(page.getByTestId('track-order-sheet')).toBeVisible();
  await shot('9-tracked');
  await app.close();
});
