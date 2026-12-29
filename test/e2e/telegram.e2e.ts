import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { _electron as electron, expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startFakeTelegramApi } from '../../src/telegram/fake-telegram-api';

const root = path.resolve(__dirname, '../..');
const shotsDir = path.join(root, 'test-results', 'screens');
const PORT = '47398';

type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

test('the owner pairs a phone, approves an escalation from Telegram and pauses Claude', async () => {
  const fake = await startFakeTelegramApi();
  const userData = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: { ...process.env, SHOPDESK_USER_DATA: userData, SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT, SHOPDESK_TELEGRAM_API_ROOT: fake.apiRoot },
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

  // 2. the operator pastes the bot token; the bot comes up
  await expect(page.getByTestId('tg-status')).toContainText('Chưa cài');
  await page.getByTestId('tg-token').fill(fake.token);
  await page.getByTestId('tg-save').click();
  await expect(page.getByTestId('tg-status')).toContainText('Đang chạy · @shopdesk_test_bot');
  await expect(page.getByTestId('tg-token')).toHaveValue('');

  // 3. the owner pairs his phone with the one-time code
  await page.getByTestId('tg-pair').click();
  const code = ((await page.getByTestId('tg-code').locator('span').textContent()) ?? '').trim();
  expect(code).toMatch(/^[A-Z2-9]{8}$/);
  fake.pushMessage('42', `/start ${code}`, 'Bố');
  await expect(page.getByTestId('tg-chat-42')).toContainText('Bố');
  await fake.waitFor(() => fake.sent.some((s) => s.method === 'sendMessage' && s.chat_id === '42' && (s.text ?? '').includes('Đã ghép nối')));

  // 4. Claude escalates a refund; the card reaches the phone
  await page.getByTestId('mcp-reveal').click();
  const token = /Bearer ([A-Za-z0-9_-]+)/.exec((await page.getByTestId('mcp-command').textContent()) ?? '')?.[1];
  const claude = new Client({ name: 'e2e', version: '0' });
  await claude.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${PORT}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  await page.evaluate(async () => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Khách Hà');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, 'em muốn hoàn tiền', item!.platformConversationId);
  });
  let ha: { id: string; latestMessageId: string; buyerMessagesSinceShopReply: { text: string }[] } | undefined;
  await expect
    .poll(async () => {
      const list = data(await claude.callTool({ name: 'list_conversations', arguments: { filter: 'all' } })) as unknown as { id: string; buyerName: string; latestMessageId: string; buyerMessagesSinceShopReply: { text: string }[] }[];
      ha = list.find((c) => c.buyerName === 'Khách Hà');
      return ha?.buyerMessagesSinceShopReply.some((m) => m.text === 'em muốn hoàn tiền') ?? false;
    })
    .toBe(true);
  const draft = 'Dạ shop xin lỗi, shop kiểm tra và báo mình ngay ạ';
  expect(data(await claude.callTool({ name: 'send_reply', arguments: { conversation_id: ha!.id, text: draft, based_on_message_id: ha!.latestMessageId } }))).toMatchObject({ status: 'escalated' });
  await expect(page.getByTestId('approvals-badge')).toHaveText('1');
  const isCard = (s: (typeof fake.sent)[number]) => s.method === 'sendMessage' && s.chat_id === '42' && (s.text ?? '').includes('em muốn hoàn tiền');
  await fake.waitFor(() => fake.sent.some(isCard));
  const card = fake.sent.find(isCard)!;
  const markup = card.body.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] };
  const send = markup.inline_keyboard.flat().find((b) => b.callback_data.startsWith('a:send:'))!;
  expect(card.text).toContain(draft);

  // 5. the owner taps ✅ Gửi on his phone: the buyer gets the draft, the app clears, the card updates
  fake.pushCallback('42', card.message_id!, send.callback_data);
  await expect(page.getByTestId('approvals-badge')).toHaveCount(0);
  await fake.waitFor(() => fake.sent.some((s) => s.method === 'editMessageText' && s.message_id === card.message_id && (s.text ?? '').includes('✅ Đã gửi tin Claude soạn')));
  await page.getByTestId('tab-inbox').click();
  await page.getByTestId('conversation-Khách Hà').click();
  await expect(page.getByTestId('thread').getByText(draft)).toBeVisible();
  await page.screenshot({ path: path.join(shotsDir, '8-telegram-approved.png') });

  // 6. /pause from the phone pauses Claude in the app
  fake.pushMessage('42', '/pause');
  await expect(page.getByTestId('pause-toggle')).toContainText('Tiếp tục Claude');
  await page.getByTestId('rail-more').click();
  await page.getByTestId('tab-activity').click();
  await expect(page.getByText('Gửi tin Claude soạn').first()).toBeVisible();

  await claude.close();
  await app.close();
  await fake.close();
});
