import { z } from 'zod';
import type { AnswersStore } from '../core/answers/answers-store';
import type { AuditLog } from '../core/audit';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import { HandbookScopeSchema, type HandbookScope, type HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import { HOLDING_DELAY_KEY, HOLDING_DELAYS, holdingDelay, type ReplyService } from '../core/replies/reply-service';
import type { Settings } from '../core/settings';
import type { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS, type AnswerView, type EscalationView, type McpInfo } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface ClaudeIpcDeps {
  escalations: EscalationsStore;
  handbooks: HandbookStore;
  replies: ReplyService;
  settings: Settings;
  audit: AuditLog;
  inbox: InboxStore;
  orders: OrdersStore;
  shops: ShopsRepo;
  answers: AnswersStore;
  mcp: { info(): McpInfo; rotateToken(): Promise<McpInfo> };
}

const Id = z.string().min(1).max(200);
const Act = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['send', 'ignore']) }),
  z.object({ action: z.enum(['edit', 'instruct']), text: z.string().trim().min(1).max(5000) }),
]);
const AnswerFilterSchema = z.object({
  period: z.enum(['today', '7d', 'all']),
  shopId: z.string().min(1).max(200).optional(),
  kind: z.enum(['auto', 'approved', 'edited', 'instructed']).optional(),
});
const HISTORY_LIMIT = 300;

function sinceIso(period: 'today' | '7d' | 'all', now = new Date()): string | undefined {
  if (period === 'all') return undefined;
  if (period === '7d') return new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

const Scope = HandbookScopeSchema.transform((s) => s as HandbookScope);

/** Approvals, handbooks, activity log, global pause and MCP info for the app's renderer. */
export function registerClaudeIpc(ipc: IpcMainLike, d: ClaudeIpcDeps): void {
  ipc.handle(CHANNELS.escalationsList, (): EscalationView[] =>
    d.escalations.pending().map((e) => ({
      ...e,
      shopName: d.shops.get(e.shopId)?.displayName ?? '',
      buyerName: d.inbox.get(e.conversationId)?.buyerName ?? '',
      lastBuyerTexts: d.escalations.buyerTexts(e.id),
      orders: d.orders.forConversation(e.conversationId).map((o) => ({ platformOrderId: o.platformOrderId, status: o.status, total: o.total, items: o.items.map((i) => `${i.name} ×${i.quantity}`).join(', ') })),
    })),
  );
  ipc.handle(CHANNELS.escalationsAct, (_e, id, action, text) => {
    const req = Act.parse(text === undefined ? { action } : { action, text });
    return d.replies.act(Id.parse(id), req.action, 'text' in req ? req.text : undefined);
  });

  ipc.handle(CHANNELS.handbooksGet, (_e, scope) => d.handbooks.get(Scope.parse(scope)));
  ipc.handle(CHANNELS.handbooksSave, (_e, scope, content) => d.handbooks.save(Scope.parse(scope), z.string().max(100_000).parse(content)));
  ipc.handle(CHANNELS.handbooksProposals, () => d.handbooks.proposals());
  ipc.handle(CHANNELS.handbooksDecide, (_e, id, accept) => d.handbooks.decide(Id.parse(id), z.boolean().parse(accept)));

  ipc.handle(CHANNELS.auditRecent, (_e, limit) => d.audit.recent(z.number().int().min(1).max(500).parse(limit)));

  ipc.handle(CHANNELS.claudePaused, () => d.settings.isPaused());
  ipc.handle(CHANNELS.claudeSetPaused, (_e, paused) => {
    const value = z.boolean().parse(paused);
    d.settings.setPaused(value);
    d.audit.record({ actor: 'operator', action: value ? 'claude.paused' : 'claude.resumed' });
  });

  ipc.handle(CHANNELS.answersList, (_e, filter): AnswerView[] => {
    const f = AnswerFilterSchema.parse(filter);
    return d.answers.list({ shopId: f.shopId, kind: f.kind, sinceIso: sinceIso(f.period), limit: HISTORY_LIMIT }).map((a) => ({
      ...a,
      shopName: d.shops.get(a.shopId)?.displayName ?? '',
      buyerName: d.inbox.get(a.conversationId)?.buyerName ?? '',
    }));
  });
  ipc.handle(CHANNELS.answersCorrect, (_e, id, text) => {
    const answer = d.answers.get(Id.parse(id));
    if (!answer) throw new Error('unknown answer');
    const right = z.string().trim().min(1).max(2000).parse(text);
    d.handbooks.propose(`shop:${answer.shopId}` as HandbookScope, `Khách hỏi: ${answer.question.join(' / ')}\nTrả lời đúng: ${right}`, 'Bố sửa câu trả lời trong Lịch sử trả lời');
    d.audit.record({ actor: 'operator', action: 'answer.corrected', shopId: answer.shopId, conversationId: answer.conversationId, details: { answerId: answer.id } });
  });

  ipc.handle(CHANNELS.repliesHoldingDelay, () => holdingDelay(d.settings));
  ipc.handle(CHANNELS.repliesSetHoldingDelay, (_e, value) => {
    const v = z.enum(HOLDING_DELAYS).parse(value);
    d.settings.set(HOLDING_DELAY_KEY, v);
    d.audit.record({ actor: 'operator', action: 'settings.holding_delay', details: { value: v } });
  });

  ipc.handle(CHANNELS.mcpInfo, () => d.mcp.info());
  ipc.handle(CHANNELS.mcpRotateToken, async () => {
    const info = await d.mcp.rotateToken();
    d.audit.record({ actor: 'operator', action: 'mcp.token_rotated' });
    return info;
  });
}
