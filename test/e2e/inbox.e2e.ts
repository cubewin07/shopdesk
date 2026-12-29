import path from 'node:path';
import { expect, root, test } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');

test('unified inbox: backfill, simulated buyer, reply, guard block', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_FAST_PACING: '1' });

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

  // 2. a simulated buyer message shows up in the open thread and under "Cần trả lời".
  //    Khách Minh's questions match no quick-reply template, so nothing answers her before the check.
  await page.getByTestId('conversation-Khách Minh').click();
  await page.getByTestId('toggle-buyer-panel').click();
  await page.getByTestId('dev-tools').locator('summary').click();
  await page.getByTestId('simulate-buyer').click();
  await expect(page.getByTestId('thread').getByText('Shop ơi bộ nồi 5 món có tặng kèm gì không ạ?')).toBeVisible();
  await expect(page.getByTestId('inbox-list').locator('section', { hasText: 'Cần trả lời' }).getByTestId('conversation-Khách Minh')).toBeVisible();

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

  // 5. a buyer's photo really loads in the chat, and opens large
  await page.getByTestId('conversation-nguyenvan_k92').click();
  const photo = page.getByTestId('thread').getByRole('button', { name: 'Xem ảnh lớn' }).locator('img');
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
  await photo.click();
  await expect.poll(() => page.getByTestId('photo-large').locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('photo-large')).toHaveCount(0);
  await app.close();
});
