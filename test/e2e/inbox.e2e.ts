import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');

test('unified inbox: backfill, simulated buyer, reply, guard block', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1' } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');

  // 1. a fake shop backfills its 3 seeded conversations
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0); // dialog closed: the app has finished opening the new shop
  await page.getByTestId('tab-inbox').click();
  await expect(page.getByTestId('conversation-Khách Hà')).toBeVisible();
  await expect(page.getByTestId('conversation-Khách Minh')).toBeVisible();
  await expect(page.getByTestId('conversation-Chị Lan')).toBeVisible();

  // 2. a simulated buyer message shows up in the open thread and under "Chưa trả lời".
  //    Khách Minh's questions match no quick-reply template, so nothing answers her before the check.
  await page.getByTestId('conversation-Khách Minh').click();
  await page.getByTestId('dev-tools').locator('summary').click();
  await page.getByTestId('simulate-buyer').click();
  await expect(page.getByTestId('thread').getByText('Shop ơi bộ nồi 5 món có tặng kèm gì không ạ?')).toBeVisible();
  await page.getByTestId('inbox-filter-needs_reply').click();
  await expect(page.getByTestId('conversation-Khách Minh')).toBeVisible();
  await page.getByTestId('inbox-filter-all').click();

  // 3. a normal reply goes out through the outbox and appears as sent by the shop
  await page.getByTestId('composer-input').fill('Dạ còn ạ');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('composer-input')).toHaveValue('');
  await expect(page.getByTestId('thread').getByText('Dạ còn ạ')).toBeVisible();
  await expect(page.getByTestId('thread').locator('[data-sender=seller_human]').last()).toBeVisible();
  await page.screenshot({ path: path.join(shotsDir, '3-inbox-reply.png') });

  // 4. a reply with a phone number and "zalo" is blocked with the reasons shown
  await page.getByTestId('composer-input').fill('zalo 0901234567');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('composer-error')).toContainText('Có số điện thoại');
  await expect(page.getByTestId('composer-error')).toContainText('Có từ bị sàn cấm (zalo, facebook…)');
  await page.screenshot({ path: path.join(shotsDir, '4-inbox-blocked.png') });
  await app.close();
});
