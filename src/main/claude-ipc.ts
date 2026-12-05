import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import { HandbookScopeSchema, type HandbookScope, type HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import { HOLDING_DELAY_KEY, HOLDING_DELAYS, holdingDelay, type ReplyService } from '../core/replies/reply-service';
import type { Settings } from '../core/settings';
import type { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS, type EscalationView, type McpInfo } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface ClaudeIpcDeps {
  escalations: EscalationsStore;
  handbooks: HandbookStore;
  replies: ReplyService;
  settings: Settings;
  audit: AuditLog;
  inbox: InboxStore;
  shops: ShopsRepo;
  mcp: { info(): McpInfo; rotateToken(): Promise<McpInfo> };
}

const Id = z.string().min(1).max(200);
const Act = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['send', 'ignore']) }),
  z.object({ action: z.enum(['edit', 'instruct']), text: z.string().trim().min(1).max(5000) }),
]);
const Scope = HandbookScopeSchema.transform((s) => s as HandbookScope);

/** Approvals, handbooks, activity log, global pause and MCP info for the app's renderer. */
export function registerClaudeIpc(ipc: IpcMainLike, d: ClaudeIpcDeps): void {
  ipc.handle(CHANNELS.escalationsList, (): EscalationView[] =>
    d.escalations.pending().map((e) => ({
      ...e,
      shopName: d.shops.get(e.shopId)?.displayName ?? '',
      buyerName: d.inbox.get(e.conversationId)?.buyerName ?? '',
      lastBuyerTexts: d.escalations.buyerTexts(e.id),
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
