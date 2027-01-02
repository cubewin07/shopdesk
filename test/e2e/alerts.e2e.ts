import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from './launch';

// What the owner is told (owner-alerts design), with a fake shop and notifications that never leave the test.
const PORT = '47421';
const RECORD = path.join(__dirname, 'record-notifications.cjs');
interface Shown {
  title: string;
  body: string;
}
type Json = Record<string, unknown>;
const data = (res: unknown): Json => JSON.parse((res as { content: { text: string }[] }).content[0]!.text) as Json;

const shown = (app: ElectronApplication): Promise<Shown[]> => app.evaluate(() => (globalThis as unknown as { shownNotifications: Shown[] }).shownNotifications.map(({ title, body }) => ({ title, body })));
const click = (app: ElectronApplication, title: string) =>
  app.evaluate((_electron, wanted) => void (globalThis as unknown as { shownNotifications: (Shown & { emit(e: string): void })[] }).shownNotifications.find((n) => n.title === wanted)!.emit('click'), title);
/** Whatever the time is when this runs. The fake shop's own old chats are not what this is about. */
const alwaysTell = (page: Page) =>
  page.evaluate(async () => {
    const s = await window.shopdesk.service.settings();
    await window.shopdesk.service.setSettings({ ...s, quiet: null, morning: null, evening: null, alerts: { ...s.alerts, waiting: false } });
  });
const DRAFT = 'Shop thử: tin cần duyệt';

test('a draft notifies once and opens its chat; a buyer message does not', async ({ launch }) => {
  const env = { SHOPDESK_FAST_PACING: '1', SHOPDESK_MCP_PORT: PORT };
  const { app, page, userData } = await launch(env, undefined, RECORD);
  await alwaysTell(page);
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

  await page.evaluate(async () => {
    const [item] = (await window.shopdesk.inbox.list({ view: 'all' })).filter((c) => c.buyerName === 'Chị Lan');
    await window.shopdesk.dev.simulateBuyerMessage(item!.shopId, 'em muốn hoàn tiền', item!.platformConversationId);
  });
  const lan = async () => ((await call('list_conversations', { filter: 'all' })) as unknown as { id: string; buyerName: string; latestMessageId: string; lastText?: string }[]).find((c) => c.buyerName === 'Chị Lan')!;
  await expect
    .poll(async () => {
      const c = await lan();
      return (await call('send_reply', { conversation_id: c.id, text: 'Dạ shop xem giúp mình ạ', based_on_message_id: c.latestMessageId })).status;
    })
    .toBe('escalated');
  await expect.poll(() => shown(app)).toEqual([{ title: DRAFT, body: 'Claude đã soạn câu trả lời cho Chị Lan.' }]);

  await page.getByTestId('tab-overview').click();
  await expect(page.getByTestId('todo-waitingOwner')).toContainText('1');
  await click(app, DRAFT);
  await expect(page.getByTestId('tab-inbox')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('thread').getByText('em muốn hoàn tiền')).toBeVisible();
  await expect(page.getByTestId('inline-draft')).toBeVisible();
  await claude.close();
  await app.close();

  // Started again, it is still listed and not told again.
  const again = await launch(env, userData, RECORD);
  await expect(again.page.getByTestId('todo-waitingOwner')).toContainText('1');
  await again.page.waitForTimeout(3_000);
  expect((await shown(again.app)).filter((n) => n.title === DRAFT)).toEqual([]);
  await again.app.close();
});
