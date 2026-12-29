import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');
const PORT = '47400';
const DRAFT = 'Dạ áo thun basic size M còn hàng ạ';

type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

test('one message when the owner approves in time, and the answer shows in Lịch sử trả lời', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');

  // 1. a fake shop, left in draft-only mode: every answer waits for approval
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  await page.getByTestId('tab-settings').click();
  await expect(page.getByRole('radiogroup', { name: 'Chế độ Claude' }).getByRole('radio', { name: 'Duyệt hết' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('holding-delay')).toHaveValue('10');

  await page.getByTestId('mcp-reveal').click();
  const token = /Bearer ([A-Za-z0-9_-]+)/.exec((await page.getByTestId('mcp-command').textContent()) ?? '')?.[1];
  const claude = new Client({ name: 'e2e', version: '0' });
  await claude.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Json = {}) => data(await claude.callTool({ name, arguments: args }));

  // 2. Claude drafts an answer: it waits in Cần duyệt, and the buyer gets nothing yet
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  const thread = page.getByTestId('thread');
  const sellerBefore = await thread.locator("[data-sender=seller_ai], [data-sender=seller_human]").count();
  const list = (await call('list_conversations', { filter: 'all' })) as unknown as { id: string; buyerName: string; latestMessageId: string }[];
  const ha = list.find((c) => c.buyerName === 'Khách Hà')!;
  expect(await call('send_reply', { conversation_id: ha.id, text: DRAFT, based_on_message_id: ha.latestMessageId })).toMatchObject({ status: 'escalated' });
  await expect(page.getByTestId('approvals-badge')).toHaveText('1');
  await page.getByTestId('tab-approvals').click();
  await expect(page.getByTestId('holding-chip')).toHaveText(/Gửi tin giữ khách sau (10|9) phút/);
  await page.screenshot({ path: path.join(shotsDir, '10-approval-countdown.png') });

  // 3. the owner approves in time: the buyer gets exactly one message, the answer
  await page.getByTestId('esc-send').click();
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  await expect(thread.getByText(DRAFT)).toBeVisible();
  await expect(thread.getByText(/shop kiểm tra rồi báo/)).toHaveCount(0);
  expect(await thread.locator("[data-sender=seller_ai], [data-sender=seller_human]").count()).toBe(sellerBefore + 1);

  // 4. the answer is in Lịch sử trả lời as "Bố duyệt"
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-history').click();
  const row = page.locator('[data-testid^="answer-"]', { hasText: DRAFT }).first();
  await expect(row.getByTestId('answer-kind')).toHaveText('Bố duyệt');
  await page.screenshot({ path: path.join(shotsDir, '11-answer-history.png') });

  // 5. the holding delay can be switched off, and stays off
  await page.getByTestId('tab-settings').click();
  await page.getByTestId('holding-delay').selectOption('off');
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('tab-settings').click();
  await expect(page.getByTestId('holding-delay')).toHaveValue('off');

  await claude.close();
  await app.close();
});
