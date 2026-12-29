import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, root, test } from './launch';

const shotsDir = path.join(root, 'test-results', 'screens');

/** The commit ShopDesk pretends to run; the fake update always "builds" bbbb… */
const running = (commit: string) => ({ SHOPDESK_FAKE_UPDATE: commit.repeat(40) });

test('one click updates and restarts; a reply still waiting is sent once afterwards', async ({ launch }) => {
  // Normal pacing: the reply is still in its typing delay when ShopDesk closes.
  const first = await launch(running('a'));
  let { app, page } = first;
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);

  // The fullest rail in the smallest window (640 px with its title bar): the pause switch keeps its 12 px margin.
  await page.setViewportSize({ width: 1040, height: 612 });
  await page.evaluate(() => window.shopdesk.claude.setPaused(true));
  await page.getByTestId('rail-more').click();
  await expect(page.getByTestId('pause-toggle')).toContainText('Tiếp tục');
  await expect(page.getByTestId('open-feedback')).toBeAttached();
  await expect(page.getByTestId('rail-update')).toBeAttached();
  const pause = (await page.getByTestId('pause-toggle').boundingBox())!;
  expect(pause.y + pause.height).toBeLessThanOrEqual(600);
  await page.screenshot({ path: path.join(shotsDir, 'rail-fullest.png') });
  await page.getByTestId('rail-more').click();
  await page.evaluate(() => window.shopdesk.claude.setPaused(false));
  await page.setViewportSize({ width: 1440, height: 900 });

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
  expect(readdirSync(path.join(first.userData, 'backups'))).toHaveLength(1);

  ({ app, page } = await launch({ ...running('b'), SHOPDESK_FAST_PACING: '1' }, first.userData));
  await expect(page.getByTestId('update-toast')).toContainText('Đã cập nhật');
  await expect(page.getByTestId('rail-update')).toHaveCount(0);
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Minh').click();
  const sent = page.getByTestId('thread').locator('[data-sender=seller_human]').filter({ hasText: 'Dạ bộ nồi này còn hàng ạ' });
  await expect(sent).toHaveCount(1);
  await app.close();
});
