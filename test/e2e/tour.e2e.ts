import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import path from 'node:path';
import { expect, root, test } from './launch';
import { fullReport, lossReport, SHOPS } from './overview-fixture';

// Visual tour: screenshots every page with realistic fake data, for design review.
// Run: pnpm exec playwright test test/e2e/tour.e2e.ts  → test-results/tour/*.png
const shots = path.join(root, 'test-results', 'tour');
const PORT = '47410';

type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

test('visual tour of every page', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="welcome"]');
  const shot = async (name: string) => {
    await page.mouse.move(700, 899); // off every control, so no tooltip or hover state is in the picture
    await page.screenshot({ path: path.join(shots, `${name}.png`), animations: 'disabled' });
  };

  await shot('00-empty');
  await page.getByTestId('add-shop').click();
  await shot('01-add-shop-dialog');
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await shot('02-add-shop-filled');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await shot('03-shop-workspace');

  await page.getByTestId('tab-settings').click();
  await shot('04-settings');
  await page.getByTestId('mcp-reveal').click();
  const token = /Bearer ([A-Za-z0-9_-]+)/.exec((await page.getByTestId('mcp-command').textContent()) ?? '')?.[1];
  const claude = new Client({ name: 'tour', version: '0' });
  await claude.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Json = {}) => data(await claude.callTool({ name, arguments: args }));

  await page.getByTestId('tab-inbox').click();
  await expect(page.getByTestId('next-up-start')).toBeVisible();
  await shot('05-inbox');
  await page.getByTestId('conversation-Khách Hà').click();
  await shot('06-inbox-thread');
  await page.getByTestId('toggle-buyer-panel').click();
  await expect(page.getByTestId('buyer-order-2781')).toBeVisible();
  await shot('06b-inbox-orders');
  await page.getByTestId('toggle-buyer-panel').click();

  await page.evaluate(async () => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Khách Hà');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, 'chảo bị bong lớp chống dính sau 2 tuần, em muốn hoàn tiền', item!.platformConversationId);
  });
  const list = (await call('list_conversations', { filter: 'all' })) as unknown as { id: string; buyerName: string; latestMessageId: string }[];
  const ha = list.find((c) => c.buyerName === 'Khách Hà')!;
  await call('send_reply', { conversation_id: ha.id, text: 'Dạ shop xin lỗi mình ạ\nMình gửi giúp shop ảnh chảo để shop kiểm tra nhé ạ', based_on_message_id: ha.latestMessageId });
  await expect(page.getByTestId('approvals-badge')).toHaveText('1');
  await expect(page.getByTestId('conversation-Khách Hà')).toContainText('Cần duyệt');
  await expect(page.getByTestId('inline-draft')).toBeVisible();
  await shot('07-inbox-escalated');
  await page.getByTestId('inline-draft').getByTestId('escalation-text').fill('Dạ shop đổi chảo mới miễn phí ship cho mình ạ');
  await expect(page.getByTestId('inline-draft').getByTestId('esc-send')).toContainText('Gửi bản đã sửa');
  await shot('07b-inbox-inline-draft-edited');
  await page.getByTestId('inline-draft').getByTestId('esc-revert').click();
  await page.getByTestId('inline-draft-write-own').click();
  await shot('07a-inbox-write-own');
  await page.getByTestId('composer-show-draft').click();

  // The smallest window, with Claude paused: the whole rail still fits.
  await page.setViewportSize({ width: 1040, height: 640 });
  await page.evaluate(() => window.shopdesk.claude.setPaused(true));
  await expect(page.getByTestId('pause-toggle')).toContainText('Tiếp tục');
  for (const id of ['tab-overview', 'tab-orders', 'add-shop', 'tab-settings', 'pause-toggle']) {
    const box = (await page.getByTestId(id).boundingBox())!;
    expect(box.y + box.height, id).toBeLessThanOrEqual(640);
  }
  await shot('07c-inbox-narrow');
  await page.evaluate(() => window.shopdesk.claude.setPaused(false));
  await page.getByTestId('toggle-buyer-panel').click();
  await shot('07d-inbox-narrow-panel');
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByTestId('tab-approvals').click();
  await shot('08-approvals');
  await page.getByTestId('tab-reviews').click();
  await page.getByTestId('reviews-average').waitFor();
  await shot('09c-reviews');
  await page.getByTestId('tab-orders').click();
  await shot('09-orders');
  await page.getByTestId('order-2781').click();
  await expect(page.getByTestId('order-drawer')).toBeVisible();
  await page.waitForTimeout(220);
  await shot('09b-order-drawer');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('order-drawer')).toHaveCount(0);

  await page.getByTestId('tab-approvals').click();
  await page.getByTestId('esc-send').click();
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);

  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-history').click();
  await expect(page.locator('[data-testid^="answer-"]').first()).toBeVisible();
  await shot('10-history');
  await page.locator('[data-testid^="answer-toggle-"]').first().click();
  await page.locator('[data-testid^="answer-wrong-"]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(200);
  await shot('10b-history-wrong-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByTestId('tab-handbooks').click();
  await expect(page.getByTestId('handbook-editor')).toBeVisible();
  await shot('11-handbooks');
  await page.locator('[data-testid^="handbook-scope-shop:"]').first().click();
  await expect(page.getByTestId('shop-info-form')).toBeVisible();
  await shot('11b-handbooks-shop-info');
  await page.getByTestId('shop-info-hours').fill('8h–22h hàng ngày');
  await page.getByTestId('shop-info-induction').fill('Chảo vân đá, nồi inox 3 đáy dùng được bếp từ; quánh nhôm thì không');
  await page.getByTestId('handbook-save').click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu thông tin shop' })).toBeVisible();
  await page.getByRole('radio', { name: 'Xem trước' }).click();
  await expect(page.getByTestId('handbook-preview')).toBeVisible();
  await shot('11c-handbooks-preview');
  await page.getByTestId('tab-activity').click().catch(() => undefined);
  await shot('12-activity');
  await page.getByTestId('open-command-palette').click();
  await page.getByPlaceholder('Tìm trang, shop hoặc khách hàng…').fill('ha');
  await expect(page.getByTestId('command-palette').getByText('Khách Hà')).toBeVisible();
  await shot('13-command-palette');
  await page.keyboard.press('Escape');
  await app.close();
});

/** Tổng quan over three fake shops with 60 days of made-up orders. */
test('visual tour of Tổng quan', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_DEMO_ORDERS: '1', SHOPDESK_MCP_PORT: PORT });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('[data-testid="welcome"]');
  const shot = async (name: string) => {
    await page.screenshot({ path: path.join(shots, `${name}.png`), animations: 'disabled' });
  };
  for (const name of ['Bếp Xinh', 'Gia dụng An Tâm', 'Kho nồi chảo']) {
    await page.getByTestId('add-shop').click();
    await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
    await page.getByLabel('Tên shop').fill(name);
    await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
    await expect(page.getByTestId(`shop-item-${name}`)).toBeVisible();
  }
  await page.getByTestId('tab-inbox').click();
  // The toasts of the new shops in the smallest window must not push the pause switch out of it. Checked first: they go after 4 seconds.
  await page.setViewportSize({ width: 1040, height: 640 });
  await expect(page.getByTestId('toast-viewport')).toBeVisible();
  const pause = (await page.getByTestId('pause-toggle').boundingBox())!;
  expect(pause.y + pause.height).toBeLessThanOrEqual(640);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByTestId('inbox-list').getByText('Kho nồi chảo').first()).toBeVisible();
  await shot('19-inbox-three-shops');
  // Only the list scrolls: hidden labels in its rows must not stretch the page.
  const page19 = page.getByTestId('inbox').locator('..');
  expect(await page19.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  expect(await page.getByTestId('inbox-list').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.getByTestId('inbox-scope').selectOption({ label: 'Bếp Xinh' });
  await page.getByTestId('inbox-search').fill('chao');
  await shot('19a-inbox-one-shop-search');
  await page.getByTestId('inbox-search-clear').click();
  await page.getByTestId('inbox-scope').selectOption('all');
  await page.getByTestId('tab-reviews').click();
  await expect(page.getByTestId('reviews-shop-Kho nồi chảo')).toContainText('chưa trả lời');
  await shot('19b-reviews-three-shops');
  await page.getByTestId('tab-overview').click();
  await expect(page.getByTestId('overview-revenue')).not.toBeEmpty(); // just after midnight in Vietnam, today has no orders yet
  await page.mouse.move(700, 899);
  await shot('20-overview-today');
  for (const [label, name] of [['Hôm qua', '20b-overview-yesterday'], ['7 ngày', '21-overview-7d'], ['30 ngày', '22-overview-30d'], ['Tháng này', '22b-overview-month']] as const) {
    await page.getByRole('radio', { name: label }).click();
    await expect(page.locator('[aria-busy="false"]')).toBeVisible();
    await expect(page.getByTestId('overview-revenue')).toContainText('₫');
    await expect(page.getByTestId('overview-shop-Kho nồi chảo')).toContainText('₫');
    await shot(name);
  }
  // Without cost prices and fees there is no profit to show: a sentence and the way to fix it.
  await expect(page.getByTestId('money-unknown')).toContainText('Điền giá vốn');
  await expect(page.getByTestId('money-bar')).toHaveCount(0);
  await page.getByTestId('overview-period-other').selectOption('quarter');
  await expect(page.getByTestId('board-bucket').getByRole('radio', { name: 'Tuần' })).toBeChecked();
  await shot('22c-overview-quarter-by-week');
  await page.getByTestId('overview-period-other').selectOption('pick');
  await expect(page.getByTestId('period-dialog')).toBeVisible();
  await page.waitForTimeout(200);
  await shot('22d-overview-choose-dates');
  await page.getByTestId('period-dialog').getByRole('button', { name: 'Xem', exact: true }).click();
  await expect(page.getByTestId('period-dialog')).toHaveCount(0);
  await page.getByTestId('scope-shop').selectOption({ label: 'Kho nồi chảo' });
  await expect(page.getByTestId('overview-shop-Bếp Xinh')).toHaveCount(0);
  await expect(page.getByTestId('compare')).toHaveCount(0);
  await shot('22e-overview-one-shop');
  await page.getByTestId('scope-shop').selectOption('any');
  await page.getByRole('radio', { name: '30 ngày' }).click();
  await expect(page.getByTestId('overview-shop-Bếp Xinh')).toContainText('₫');
  await page.getByTestId('slot-0-20').hover();
  await expect(page.getByTestId('board-readout')).toContainText('đơn');
  await expect(page.getByTestId('board-tip')).toBeVisible();
  await shot('23-overview-tooltip');
  await page.getByTestId('overview').evaluate((el) => el.parentElement!.scrollTo(0, 9999));
  await page.mouse.move(100, 899);
  await expect(page.getByTestId('where-bar')).toContainText('30 ngày, Tất cả sàn');
  await shot('24-overview-bottom');
  await page.getByRole('radio', { name: 'Bị trả' }).click();
  await expect(page.getByTestId('top-product').first()).toContainText('bán');
  await shot('24b-overview-returned');
  await page.getByTestId('where-bar').getByRole('button').click();
  await expect(page.getByTestId('where-bar')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: '30 ngày' })).toBeFocused();
  await page.setViewportSize({ width: 1040, height: 640 });
  await page.getByRole('radio', { name: 'Hôm qua' }).click();
  await page.getByTestId('overview').evaluate((el) => el.parentElement!.scrollTo(0, 0));
  await shot('25-overview-narrow');
  expect(await page.getByTestId('overview').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByTestId('todo-toShip').click();
  await expect(page.getByTestId('status-chip-to_ship')).toHaveAttribute('aria-pressed', 'true');
  await shot('26-orders-to-ship');
  await app.close();
});

/** Tổng quan with every part filled in, from an invented report: money, comparison and service in all their states. */
test('visual tour of Tổng quan with everything known', async ({ launch }) => {
  const { app, page } = await launch({ SHOPDESK_MCP_PORT: PORT });
  await page.waitForSelector('[data-testid="welcome"]');
  /** `at`: how far down, or the part to bring to the top. */
  const shot = async (name: string, at: number | string = 0) => {
    if (typeof at === 'string') await page.getByTestId(at).evaluate((el) => el.scrollIntoView());
    else await page.getByTestId('overview').evaluate((el, y) => el.parentElement!.scrollTo(0, y), at);
    await page.screenshot({ path: path.join(shots, `${name}.png`), animations: 'disabled' });
  };
  const shotHere = (name: string) => page.screenshot({ path: path.join(shots, `${name}.png`), animations: 'disabled' });
  const answer = async (report: unknown) => {
    await app.evaluate(
      ({ ipcMain }, x) => {
        for (const [channel, value] of [['shops:list', x.shops], ['overview:get', x.report]] as const) {
          ipcMain.removeHandler(channel);
          ipcMain.handle(channel, () => value);
        }
      },
      { shops: SHOPS, report },
    );
    await page.reload();
    await page.getByTestId('overview-revenue').waitFor();
  };
  const fits = () => page.getByTestId('overview').evaluate((el) => el.parentElement!.scrollWidth <= el.parentElement!.clientWidth);

  for (const [size, width, height] of [['', 1440, 900], ['-narrow', 1040, 640]] as const) {
    await page.setViewportSize({ width, height });
    await answer(fullReport());
    await page.getByRole('radio', { name: 'Tháng này' }).click();
    await expect(page.getByTestId('money-title')).toHaveText('Cứ 100.000 ₫ bán ra, bạn giữ lại 25.100 ₫');
    await shot(`27-overview-full${size}`);
    await page.getByTestId('sales-chart').focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('sales-readout')).toContainText('Tháng trước');
    await shot(`27a-overview-sales-chart${size}`, 'sales-chart');
    await page.getByTestId('money-path').focus();
    for (const key of ['ArrowRight', 'ArrowRight']) await page.keyboard.press(key);
    await expect(page.getByTestId('money-readout')).toContainText('hoa hồng');
    await shot(`27b-overview-money-read${size}`, 'money-path');
    await shot(`27c-overview-compare${size}`, 'compare');
    await page.getByRole('radio', { name: 'Theo shop' }).click();
    await page.getByRole('radio', { name: 'Đang giảm' }).click();
    await shot(`27d-overview-bottom${size}`, 9999);
    expect(await fits()).toBe(true);
    await page.getByRole('radio', { name: 'Lãi', exact: true }).click();
    await page.getByTestId('profit-note').scrollIntoViewIfNeeded();
    await shotHere(`27e-overview-product-profit${size}`);
    expect(await fits()).toBe(true);

    await answer(lossReport());
    await page.getByRole('radio', { name: 'Tháng này' }).click();
    await expect(page.getByTestId('money-title')).toContainText('bạn lỗ');
    await shot(`28-overview-loss${size}`, 'money-path');
    expect(await fits()).toBe(true);
  }
  await app.close();
});
