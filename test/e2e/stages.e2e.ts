import { expect, test } from './launch';

test('rollout stages: a shop in Chạy thử records replies and sends the buyer nothing', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_FAST_PACING: '1' });

  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  // Settings: the fake shop starts in Duyệt hết; move it to Chạy thử. Tự động then waits for Duyệt hết.
  await page.getByTestId('tab-settings').click();
  const stages = page.getByRole('radiogroup', { name: 'Chế độ Claude' });
  await expect(stages.getByRole('radio', { name: 'Duyệt hết' })).toHaveAttribute('aria-checked', 'true');
  await stages.getByRole('radio', { name: 'Chạy thử' }).click();
  await expect(stages.getByRole('radio', { name: 'Chạy thử' })).toHaveAttribute('aria-checked', 'true');
  await expect(stages.getByRole('radio', { name: 'Tự động' })).toBeDisabled();
  await expect(page.getByTestId('shop-item-Shop thử')).toContainText('Chạy thử');

  // Inbox: the reply box says so, and a reply is recorded, not delivered to the (fake) platform.
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Minh').click();
  await expect(page.getByTestId('composer-dry-run-note')).toBeVisible();
  await page.getByTestId('composer-input').fill('Dạ còn ạ');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('thread').getByText('Chạy thử: chưa gửi cho khách')).toBeVisible();
  await expect(page.getByTestId('thread').locator('[data-sender=seller_human]', { hasText: 'Dạ còn ạ' })).toHaveCount(0);
  await app.close();
});
