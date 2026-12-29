import Database from 'better-sqlite3';
import path from 'node:path';
import { expect, root, test, type Page } from './launch';

const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();

/** Invented rows, as a payout file and a bank statement would bring them. */
function seed(userData: string): void {
  const db = new Database(path.join(userData, 'shopdesk.sqlite'));
  const { id: shop } = db.prepare('SELECT id FROM shops').get() as { id: string };
  const order = db.prepare("INSERT INTO orders (shop_id, platform_order_id, status, total, items_json, created_at, updated_at, raw_json) VALUES (?, ?, 'completed', 500000, '[]', ?, ?, '{}')");
  const line = db.prepare(
    `INSERT INTO settlements (id, shop_id, platform_order_id, payout_ref, settled_at, gross, refund, commission, payment_fee, shipping_fee, affiliate, return_cost, tax, other_fee, net, natural_key, created_at)
     VALUES (@id, @shop, @id, 'P1', @at, 500000, 0, 60000, 0, 0, 0, 0, 0, 0, @net, @id, @at)`,
  );
  for (const id of ['KHOP1', 'LECH1', 'TRE1']) order.run(shop, id, at(20), at(20));
  line.run({ id: 'KHOP1', shop, at: at(12), net: 440_000 });
  line.run({ id: 'LECH1', shop, at: at(12), net: 400_000 });
  db.prepare("INSERT INTO imports (id, kind, shop_id, file_name, rows_added, rows_known, rows_skipped, covers_from, covers_to, created_at) VALUES ('i1', 'payouts', ?, 'a.xlsx', 2, 0, 0, ?, ?, ?)").run(shop, at(25), at(0), at(0));
  db.prepare("INSERT INTO payouts (id, shop_id, ref, paid_at, amount, created_at) VALUES ('p1', ?, 'P1', ?, 840000, ?)").run(shop, at(11), at(11));
  const bank = db.prepare('INSERT INTO bank_entries (id, booked_at, amount, description, natural_key, created_at) VALUES (?, ?, 840000, ?, ?, ?)');
  for (const id of ['CK MOT', 'CK HAI']) bank.run(id, at(10), id, id, at(10));
  db.close();
}

async function openReconcile(page: Page): Promise<void> {
  await page.getByTestId('tab-money').click();
  await page.getByRole('radio', { name: 'Đối soát' }).click();
}

test('Đối soát: from needing a file to a payout matched by hand', async ({ launch }) => {
  const first = await launch();
  await first.page.getByTestId('add-shop').click();
  await first.page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await first.page.getByLabel('Tên shop').fill('Shop thử');
  await first.page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(first.page.getByLabel('Tên shop')).toHaveCount(0);
  await openReconcile(first.page);
  await expect(first.page.getByTestId('reconcile-needs-file')).toBeVisible();
  await first.app.close();
  seed(first.userData);

  const { app, page } = await launch({}, first.userData);
  page.setDefaultTimeout(8_000);
  await openReconcile(page);
  // What is wrong comes first: the late order is worth more than the difference.
  await expect(page.getByTestId('reconcile-order-TRE1')).toContainText('Quá hạn chưa trả');
  await expect(page.getByTestId('reconcile-order-LECH1')).toContainText(/Thiếu 40\.000\s₫/);
  await page.getByTestId('reconcile-order-LECH1').getByRole('button').click();
  await expect(page.getByTestId('reconcile-order-sheet')).toContainText('lần trả P1');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('reconcile-order-sheet')).toHaveCount(0);

  // Two entries fit, so the owner picks; undoing leaves it to him again.
  const payout = page.getByTestId('payout-P1');
  await expect(payout).toContainText('Cần bạn chọn khoản tiền vào');
  await payout.getByRole('button').click();
  await page.getByRole('button', { name: /Ghép với CK HAI/ }).click();
  await expect(page.getByTestId('payout-sheet')).toContainText('Bạn đã ghép khoản này.');
  await page.screenshot({ path: path.join(root, 'test-results', 'screens', 'reconcile-payout.png') });
  await page.getByTestId('payout-undo').click();
  await expect(page.getByTestId('bank-choice')).toHaveCount(2);
  await page.keyboard.press('Escape');

  // A smaller window than the test's own still has no sideways scrolling.
  await page.setViewportSize({ width: 1040, height: 640 });
  expect(await page.getByTestId('money-reconcile').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await page.getByTestId('rule-tolerance').fill('50.000');
  await page.getByTestId('rule-tolerance').press('Enter');
  await expect(page.getByTestId('reconcile-order-LECH1')).toHaveCount(0);

  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('Ghép tiền sàn trả với ngân hàng', { exact: true })).toBeVisible();
  await expect(page.getByText('Bỏ ghép tiền sàn trả với ngân hàng')).toBeVisible();
  await expect(page.getByText(/bỏ qua chênh lệch đến 50\.000/)).toBeVisible();
  await app.close();
});
