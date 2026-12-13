import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decisionMessage, startFakeMessagesApi } from '../../src/autopilot/fake-messages-api';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');
const PORT = '47399';
const FAKE_KEY = 'sk-ant-e2e-fakefakefakefakefakefake0000';
const QUESTION = 'áo đen còn size M không shop';
const ANSWER = 'Dạ áo đen size M còn hàng ạ';

test('the autopilot answers a buyer through the fake Messages API', async () => {
  const api = await startFakeMessagesApi();
  // Every run gets a reply decision; only the run that saw our question gets ANSWER.
  api.script((body: { messages: { content: unknown }[] }) => {
    const turn = JSON.stringify(body.messages[0]?.content ?? '');
    const text = turn.includes(QUESTION) ? ANSWER : 'Dạ shop chào mình ạ';
    return { json: decisionMessage({ action: 'reply', text, category: '', reason: 'e2e', confidence: 'high' }) };
  });
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT, SHOPDESK_ANTHROPIC_BASE_URL: api.baseURL },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');

  // 1. a fake shop in auto mode
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  await page.getByTestId('tab-settings').click();
  await page.getByRole('radiogroup', { name: 'Chế độ Claude' }).getByRole('radio', { name: 'Tự động' }).click();

  // 2. paste the key (checked against the fake API), hand the shop to the autopilot, switch it on
  await expect(page.getByTestId('ap-status')).toContainText('Chưa có khóa API');
  await page.getByTestId('ap-key').fill(FAKE_KEY);
  await page.getByTestId('ap-save').click();
  await expect(page.getByTestId('ap-status')).toContainText('Khóa API hợp lệ');
  await expect(page.getByTestId('ap-key')).toHaveValue('');
  expect(api.requests.some((r) => r.method === 'GET' && r.path === '/v1/models/claude-opus-5-5' && r.headers.authorization === `Bearer ${FAKE_KEY}`)).toBe(true);
  await page.locator('[data-testid^="ap-duty-"]').first().selectOption('autopilot');
  await page.getByTestId('ap-enabled').click();
  await expect(page.getByTestId('ap-enabled')).toHaveAttribute('aria-checked', 'true');

  // 3. a buyer writes; after the debounce the autopilot answers through the pipeline
  await page.evaluate(async (question) => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Khách Hà');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, question, item!.platformConversationId);
  }, QUESTION);
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  await expect(page.getByTestId('thread').getByText(ANSWER)).toBeVisible({ timeout: 45_000 });

  // The request carried the safety settings, and the key never reached the page.
  const run = api.requests.find((r) => r.method === 'POST' && JSON.stringify(r.body).includes(QUESTION))!;
  expect(run.body).toMatchObject({ model: 'claude-opus-5-5', fallbacks: 'default', thinking: { type: 'adaptive' } });
  expect(await page.content()).not.toContain(FAKE_KEY);

  await page.getByTestId('tab-settings').click();
  await expect(page.getByTestId('ap-today')).toContainText('lượt');
  await expect(page.getByTestId('ap-today')).not.toContainText('Hôm nay: 0 lượt');
  await page.screenshot({ path: path.join(shotsDir, '9-autopilot.png') });

  await app.close();
  await api.close();
});
