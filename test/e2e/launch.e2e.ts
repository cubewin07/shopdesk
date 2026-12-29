import path from 'node:path';
import { expect, root, test } from './launch';

test('launch() gives ShopDesk\'s own window, also when a shop\'s page is there first', async ({ launch }) => {
  const first = await launch();
  await first.page.getByTestId('add-shop').click();
  await first.page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await first.page.getByLabel('Tên shop').fill('Shop thử');
  await first.page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(first.page.getByLabel('Tên shop')).toHaveCount(0);
  await first.app.close();

  const { app, page } = await launch({}, first.userData, path.join(root, 'test/e2e/slow-window.cjs'));
  await expect(page.getByTestId('shop-rail')).toContainText('Shop thử');
  await app.close();
});
