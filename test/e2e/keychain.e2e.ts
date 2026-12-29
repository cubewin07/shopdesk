import path from 'node:path';
import { expect, root, test } from './launch';

test('the window still shows when the Keychain question after an update waits longer than 15 s', async ({ launch }) => {
  const first = await launch();
  await first.page.getByTestId('add-shop').click();
  await first.page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await first.page.getByLabel('Tên shop').fill('Shop thử');
  await first.page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(first.page.getByLabel('Tên shop')).toHaveCount(0);
  await first.app.close();

  // With a shop to open, an unfixed ShopDesk stays blank here and launch() never sees the rail.
  const { app, page } = await launch({}, first.userData, path.join(root, 'test/e2e/slow-keychain.cjs'));
  await expect(page.getByTestId('shop-rail')).toContainText('Shop thử');
  await app.close();
});
