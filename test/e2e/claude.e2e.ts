import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');
const PORT = '47401';

type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

test('Claude answers over MCP, escalates a refund, the operator approves, pause stops sends', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT } });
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

  // 2. the operator copies the connection command; Claude connects with its token
  await expect(page.getByTestId('mcp-status')).toContainText('Đang chạy');
  await page.getByTestId('mcp-reveal').click();
  const command = (await page.getByTestId('mcp-command').textContent()) ?? '';
  const token = /Bearer ([A-Za-z0-9_-]+)/.exec(command)?.[1];
  expect(command).toContain(`http://127.0.0.1:${PORT}/mcp`);
  expect(token).toBeTruthy();
  const claude = new Client({ name: 'e2e', version: '0' });
  await claude.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Json = {}) => data(await claude.callTool({ name, arguments: args }));

  // 3. a routine question is answered automatically and shows in the thread as Claude's
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  await page.getByTestId('dev-tools').locator('summary').click();
  await page.getByTestId('simulate-buyer').click();
  await expect(page.getByTestId('thread').getByText('Shop ơi bộ nồi 5 món có tặng kèm gì không ạ?')).toBeVisible();
  const pick = async () => {
    const list = (await call('list_conversations', { filter: 'all' })) as unknown as { id: string; buyerName: string; latestMessageId: string }[];
    return list.find((c) => c.buyerName === 'Khách Hà')!;
  };
  // A quick-reply template answers her earlier "bếp từ" question first, one message per line. While
  // those are still queued, Claude's reply would be a double and is refused as stale; like Claude on
  // duty (spec §6.4 step 3), the test re-reads the conversation and tries again. Stale sends nothing.
  let ha = await pick();
  await expect
    .poll(async () => {
      ha = await pick();
      return (await call('send_reply', { conversation_id: ha.id, text: 'Dạ còn ạ', based_on_message_id: ha.latestMessageId })).status;
    })
    .toBe('sent');
  await expect(page.getByTestId('thread').getByText('Dạ còn ạ')).toBeVisible();
  await expect(page.getByTestId('thread').locator('[data-sender=seller_ai]').first()).toBeVisible();

  // 4. a refund request is escalated to Cần duyệt
  await page.evaluate(async () => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Khách Hà');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, 'em muốn hoàn tiền', item!.platformConversationId);
  });
  await expect(page.getByTestId('thread').getByText('em muốn hoàn tiền')).toBeVisible();
  ha = await pick();
  expect(await call('send_reply', { conversation_id: ha.id, text: 'Dạ shop xin lỗi, shop kiểm tra và báo mình ngay ạ', based_on_message_id: ha.latestMessageId })).toMatchObject({
    status: 'escalated',
  });
  await expect(page.getByTestId('approvals-badge')).toHaveText('1');
  // the holding message waits for the delay (10 min by default): nothing reaches the buyer yet
  await expect(page.getByTestId('thread').getByText(/shop kiểm tra rồi báo/)).toHaveCount(0);
  await page.getByTestId('tab-approvals').click();
  await expect(page.getByText('Khách nhắn')).toBeVisible();
  await expect(page.locator('li', { hasText: 'Khách nhắn' }).getByText('em muốn hoàn tiền')).toBeVisible();
  await expect(page.getByTestId('escalation-text')).toHaveValue('Dạ shop xin lỗi, shop kiểm tra và báo mình ngay ạ');
  await page.screenshot({ path: path.join(shotsDir, '5-approvals.png') });

  // 5. the operator sends the draft; it reaches the thread and the badge clears
  await page.getByTestId('esc-send').click();
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);
  await expect(page.getByText('Không có gì cần duyệt')).toBeVisible();
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  await expect(page.getByTestId('thread').getByText('Dạ shop xin lỗi, shop kiểm tra và báo mình ngay ạ')).toBeVisible();

  // 6. the global pause stops Claude's sends
  await page.getByTestId('pause-toggle').click();
  await page.getByTestId('confirm-pause').click();
  await expect(page.getByTestId('pause-toggle')).toContainText('Tiếp tục Claude');
  ha = await pick();
  expect(await call('send_reply', { conversation_id: ha.id, text: 'Dạ ạ', based_on_message_id: ha.latestMessageId })).toEqual({ status: 'paused' });

  // 7. the activity log recorded it all
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('Chuyển chủ shop duyệt').first()).toBeVisible();
  await expect(page.getByText('Tạm dừng Claude').first()).toBeVisible();

  await claude.close();
  await app.close();
});
