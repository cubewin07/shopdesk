import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');

/** The commit ShopDesk pretends to run; the fake update always "builds" bbbb… */
const launch = async (userData: string, commit: string, extra: Record<string, string> = {}) => {
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAKE_UPDATE: commit.repeat(40), ...extra } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');
  return { app, page };
};

test('one click updates and restarts; a reply still waiting is sent once afterwards', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  // Normal pacing: the reply is still in its typing delay when ShopDesk closes.
  let { app, page } = await launch(userData, 'a');
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  await page.getByTestId('rail-update').click();
  await expect(page.getByTestId('update-start')).toBeInViewport();
  await page.screenshot({ path: path.join(shotsDir, 'update-available.png') });

  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Minh').click();
  await page.getByTestId('composer-input').fill('Dạ bộ nồi này còn hàng ạ');
  await page.getByTestId('composer-send').click();
  await expect(page.getByTestId('composer-input')).toHaveValue('');

  await page.getByTestId('rail-update').click();
  const closed = app.waitForEvent('close');
  await page.getByTestId('update-start').click();
  await expect(page.getByTestId('update-step')).toBeVisible();
  await closed;
  expect(readdirSync(path.join(userData, 'backups'))).toHaveLength(1);

  ({ app, page } = await launch(userData, 'b', { SHOPDESK_FAST_PACING: '1' }));
  await expect(page.getByTestId('update-toast')).toContainText('Đã cập nhật');
  await expect(page.getByTestId('rail-update')).toHaveCount(0);
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Minh').click();
  const sent = page.getByTestId('thread').locator('[data-sender=seller_human]').filter({ hasText: 'Dạ bộ nồi này còn hàng ạ' });
  await expect(sent).toHaveCount(1);
  await app.close();
});
