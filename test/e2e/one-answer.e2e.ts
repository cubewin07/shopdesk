import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const PORT = '47419';

type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

test('one answer per question: Claude waits while a person types, and an answered chat loses its draft', async () => {
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({ args: [root], cwd: root, env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT } });
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="shop-rail"]');

  // a fake shop in auto mode, and Claude connected over MCP
  await page.getByTestId('add-shop').click();
  await page.getByRole('radio', { name: 'Thử nghiệm' }).check();
  await page.getByLabel('Tên shop').fill('Shop thử');
  await page.getByRole('button', { name: 'Thêm shop', exact: true }).click();
  await expect(page.getByTestId('shop-item-Shop thử')).toBeVisible();
  await expect(page.getByLabel('Tên shop')).toHaveCount(0);
  await page.getByTestId('tab-settings').click();
  await page.getByRole('radiogroup', { name: 'Chế độ Claude' }).getByRole('radio', { name: 'Tự động' }).click();
  await expect(page.getByTestId('mcp-status')).toContainText('Đang chạy');
  await page.getByTestId('mcp-reveal').click();
  const token = /Bearer ([A-Za-z0-9_-]+)/.exec((await page.getByTestId('mcp-command').textContent()) ?? '')?.[1];
  const claude = new Client({ name: 'e2e', version: '0' });
  await claude.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Json = {}) => data(await claude.callTool({ name, arguments: args }));
  // Chị Lan has no return in progress, which would send every reply to the owner.
  const lan = async () => {
    const list = (await call('list_conversations', { filter: 'all' })) as unknown as { id: string; buyerName: string; latestMessageId: string }[];
    return list.find((c) => c.buyerName === 'Chị Lan')!;
  };
  const reply = async (text: string) => {
    const c = await lan();
    return call('send_reply', { conversation_id: c.id, text, based_on_message_id: c.latestMessageId });
  };

  // 1. while a person types, Claude is held; once the text is cleared it may answer
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Chị Lan').click();
  const box = page.getByTestId('composer-input');
  await box.fill('Dạ để em xem');
  await expect.poll(() => reply('CLAUDE KHÔNG ĐƯỢC GỬI')).toEqual({ status: 'held' });
  await box.fill('');
  await expect.poll(async () => (await reply('Dạ Claude trả lời ạ')).status).toBe('sent');
  const thread = page.getByTestId('thread');
  await expect(thread.locator('[data-sender=seller_ai]').getByText('Dạ Claude trả lời ạ')).toBeVisible();
  await expect(thread.getByText('CLAUDE KHÔNG ĐƯỢC GỬI')).toHaveCount(0);

  // 2. Claude hands a refund to the owner; a person answers in the inbox, and the draft goes away
  await page.evaluate(async () => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Chị Lan');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, 'em muốn hoàn tiền', item!.platformConversationId);
  });
  await expect(thread.getByText('em muốn hoàn tiền')).toBeVisible();
  expect(await reply('NHÁP CỦA CLAUDE')).toMatchObject({ status: 'escalated' });
  await expect(page.getByTestId('inline-draft')).toBeVisible();
  await box.fill('Dạ shop hoàn cho mình ạ');
  await page.getByTestId('composer-send').click();
  await expect(thread.getByText('Dạ shop hoàn cho mình ạ')).toBeVisible();
  await expect(page.getByTestId('inline-draft')).toHaveCount(0);
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);

  // 3. a late Claude finds nothing to do
  const late = await lan();
  expect(await call('escalate', { conversation_id: late.id, category: 'returns', reason: 'x', draft_reply: 'NHÁP MUỘN' })).toEqual({ status: 'stale' });
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);

  await claude.close();
  await app.close();
});
