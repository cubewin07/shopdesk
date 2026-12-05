import { beforeEach, describe, expect, test } from 'vitest';
import { replyFixture } from '../core/replies/test-helpers';
import { CHANNELS, type McpInfo } from '../shared/ipc';
import { registerClaudeIpc } from './claude-ipc';
import type { IpcMainLike } from './ipc';

class FakeIpcMain implements IpcMainLike {
  handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) {
    this.handlers.set(channel, fn);
  }
  on() {}
  async invoke(channel: string, ...args: unknown[]) {
    const fn = this.handlers.get(channel);
    if (!fn) throw new Error(`no handler for ${channel}`);
    return fn({}, ...args);
  }
}

let f: ReturnType<typeof replyFixture>;
let ipc: FakeIpcMain;
let rotations: number;
const info: McpInfo = { running: true, port: 47321, url: 'http://127.0.0.1:47321/mcp', error: null, token: 'tok' };

beforeEach(() => {
  f = replyFixture();
  ipc = new FakeIpcMain();
  rotations = 0;
  registerClaudeIpc(ipc, {
    escalations: f.escalations,
    handbooks: f.handbooks,
    replies: f.replies,
    settings: f.settings,
    audit: f.audit,
    inbox: f.inbox,
    orders: f.orders,
    shops: f.repo,
    answers: f.answers,
    mcp: {
      info: () => info,
      rotateToken: async () => {
        rotations++;
        return { ...info, token: 'new' };
      },
    },
  });
});

const escalated = () => {
  const b = f.buyer('em muốn hoàn tiền');
  f.buyer('hàng bị lỗi');
  const r = f.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'x', draftReply: 'Dạ shop kiểm tra ạ', sendHoldingMessage: false });
  if (r.status !== 'escalated') throw new Error('expected escalation');
  return r.escalationId;
};

describe('claude ipc', () => {
  test('escalations:list adds shop, buyer and the latest buyer texts', async () => {
    const id = escalated();
    expect(await ipc.invoke(CHANNELS.escalationsList)).toEqual([
      expect.objectContaining({ id, shopName: 'Shop Hà', buyerName: 'Khách Hà', lastBuyerTexts: ['em muốn hoàn tiền', 'hàng bị lỗi'], draftText: 'Dạ shop kiểm tra ạ' }),
    ]);
  });

  test("escalations:list includes the buyer's orders", async () => {
    const id = escalated();
    f.order('c1', { platformOrderId: '2790', status: 'return_refund', total: 289000, items: [{ name: 'QUẦN JEAN', quantity: 1, price: 289000 }] });
    const [view] = (await ipc.invoke(CHANNELS.escalationsList)) as { id: string; orders: unknown[] }[];
    expect(view?.id).toBe(id);
    expect(view?.orders).toEqual([{ platformOrderId: '2790', status: 'return_refund', total: 289000, items: 'QUẦN JEAN ×1' }]);
  });

  test('the buyer texts survive the holding message being sent', async () => {
    const b = f.buyer('em muốn hoàn tiền');
    f.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'x', draftReply: 'nháp' });
    f.deliverAll();
    f.buyer('shop ơi trả lời em đi');
    const [view] = (await ipc.invoke(CHANNELS.escalationsList)) as { lastBuyerTexts: string[] }[];
    expect(view?.lastBuyerTexts).toEqual(['em muốn hoàn tiền', 'shop ơi trả lời em đi']);
  });

  test('escalations:act validates and acts', async () => {
    const id = escalated();
    await expect(ipc.invoke(CHANNELS.escalationsAct, id, 'nuke')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.escalationsAct, id, 'instruct')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.escalationsAct, id, 'edit', 'x'.repeat(5001))).rejects.toThrow();
    expect(await ipc.invoke(CHANNELS.escalationsAct, id, 'send')).toEqual({ status: 'done' });
    expect(f.escalations.get(id)?.status).toBe('sent_draft');
  });

  test('handbooks get, save, proposals and decide', async () => {
    expect(await ipc.invoke(CHANNELS.handbooksSave, `shop:${f.shop.id}`, 'Áo thun')).toBe(1);
    expect(await ipc.invoke(CHANNELS.handbooksGet, `shop:${f.shop.id}`)).toMatchObject({ content: 'Áo thun', version: 1 });
    await expect(ipc.invoke(CHANNELS.handbooksSave, 'evil', 'x')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.handbooksSave, 'global', 'x'.repeat(100_001))).rejects.toThrow();
    const pid = f.handbooks.propose(`shop:${f.shop.id}`, 'Ship 2 ngày', 'hay hỏi');
    expect(await ipc.invoke(CHANNELS.handbooksProposals)).toEqual([expect.objectContaining({ id: pid })]);
    await ipc.invoke(CHANNELS.handbooksDecide, pid, true);
    expect(f.handbooks.get(`shop:${f.shop.id}`).content).toBe('Áo thun\n\nShip 2 ngày');
    await expect(ipc.invoke(CHANNELS.handbooksDecide, pid, 'yes')).rejects.toThrow();
  });

  test('pause switch', async () => {
    expect(await ipc.invoke(CHANNELS.claudePaused)).toBe(false);
    await ipc.invoke(CHANNELS.claudeSetPaused, true);
    expect(await ipc.invoke(CHANNELS.claudePaused)).toBe(true);
    expect(f.audit.recent(1)[0]).toMatchObject({ actor: 'operator', action: 'claude.paused' });
    await expect(ipc.invoke(CHANNELS.claudeSetPaused, 'yes')).rejects.toThrow();
  });

  test('audit:recent bounds its limit', async () => {
    f.audit.record({ actor: 'system', action: 'x' });
    expect(await ipc.invoke(CHANNELS.auditRecent, 10)).toHaveLength(1);
    await expect(ipc.invoke(CHANNELS.auditRecent, 1000)).rejects.toThrow();
  });

  test('mcp info and token rotation', async () => {
    expect(await ipc.invoke(CHANNELS.mcpInfo)).toEqual(info);
    expect(await ipc.invoke(CHANNELS.mcpRotateToken)).toMatchObject({ token: 'new' });
    expect(rotations).toBe(1);
  });
});

describe('holding delay', () => {
  test('defaults to 10 and saves a valid value', async () => {
    expect(await ipc.invoke(CHANNELS.repliesHoldingDelay)).toBe('10');
    await ipc.invoke(CHANNELS.repliesSetHoldingDelay, 'off');
    expect(await ipc.invoke(CHANNELS.repliesHoldingDelay)).toBe('off');
    expect(f.settings.get('holding.delayMinutes')).toBe('off');
    expect(f.audit.recent(5).some((e) => e.action === 'settings.holding_delay')).toBe(true);
  });

  test("rejects '7'", async () => {
    await expect(ipc.invoke(CHANNELS.repliesSetHoldingDelay, '7')).rejects.toThrow();
    expect(await ipc.invoke(CHANNELS.repliesHoldingDelay)).toBe('10');
  });
});

describe('answers', () => {
  const answered = () => {
    const b = f.buyer('size M còn không ạ');
    f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ còn ạ', basedOnMessageId: b.messageId });
    return f.answers.list({ limit: 1 })[0]!;
  };

  test('list maps the period to sinceIso and adds names', async () => {
    const a = answered();
    expect(await ipc.invoke(CHANNELS.answersList, { period: 'today' })).toEqual([expect.objectContaining({ id: a.id, shopName: 'Shop Hà', buyerName: 'Khách Hà', kind: 'auto' })]);
    f.db.prepare('UPDATE answers SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 10 * 86_400_000).toISOString(), a.id);
    expect(await ipc.invoke(CHANNELS.answersList, { period: '7d' })).toEqual([]);
    expect(await ipc.invoke(CHANNELS.answersList, { period: 'all', kind: 'auto', shopId: f.shop.id })).toHaveLength(1);
    expect(await ipc.invoke(CHANNELS.answersList, { period: 'all', kind: 'edited' })).toEqual([]);
    await expect(ipc.invoke(CHANNELS.answersList, { period: 'year' })).rejects.toThrow();
  });

  test('correct makes a handbook proposal and sends nothing', async () => {
    const a = answered();
    const before = f.sent.length;
    await ipc.invoke(CHANNELS.answersCorrect, a.id, 'Dạ size M hết rồi ạ');
    expect(f.sent.length).toBe(before);
    expect(f.handbooks.proposals()).toEqual([
      expect.objectContaining({ scope: `shop:${f.shop.id}`, text: 'Khách hỏi: size M còn không ạ\nTrả lời đúng: Dạ size M hết rồi ạ', reason: 'Bố sửa câu trả lời trong Lịch sử trả lời' }),
    ]);
    expect(f.audit.recent(5).some((e) => e.action === 'answer.corrected')).toBe(true);
    await expect(ipc.invoke(CHANNELS.answersCorrect, a.id, '  ')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.answersCorrect, 'nope', 'x')).rejects.toThrow();
  });
});

