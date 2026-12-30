import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { HandbookScopeSchema } from '../core/handbooks/handbook-store';
import { ok, type McpDeps } from './deps';

const Id = z.string().min(1).max(200);

const AUTOPILOT = { status: 'invalid', error: 'autopilot_on_duty' } as const;

export function registerWriteTools(server: McpServer, d: McpDeps): void {
  /** The duty lock (spec §6.11): a shop held by the autopilot is never answered from the MCP session. */
  const onAutopilot = (conversationId: string) => {
    const owner = d.inbox.shopOf(conversationId);
    return owner !== null && d.duty.holder(owner.shopId) === 'autopilot';
  };
  server.registerTool(
    'send_reply',
    {
      description:
        'Reply to a buyer. Goes through the safety pipeline: sensitive topics, risky orders, draft-only shops and low confidence are escalated to the owner instead of sent; phone numbers, links and banned words are blocked. ' +
        'State prices, stock, promotions or policies only from search_products or get_handbook; if they are missing, call escalate. ' +
        'based_on_message_id = latestMessageId you read. split_lines (default true) sends one message per line. ' +
        'Returns sent | escalated | blocked | stale (re-read the conversation, then retry) | held (the owner is typing there: skip it, a buyer_message or owner_instruction event follows if it still needs a reply) | paused (stop) | invalid.',
      inputSchema: {
        conversation_id: Id,
        text: z.string().min(1).max(5000),
        based_on_message_id: Id.nullable(),
        split_lines: z.boolean().optional(),
        confidence: z.enum(['high', 'low']).optional(),
      },
    },
    ({ conversation_id, text, based_on_message_id, split_lines, confidence }) =>
      onAutopilot(conversation_id) ? ok(AUTOPILOT) : ok(d.replies.sendReply({ conversationId: conversation_id, text, basedOnMessageId: based_on_message_id, splitLines: split_lines, confidence })),
  );

  server.registerTool(
    'escalate',
    {
      description:
        'Hand the conversation to the owner with your suggested reply (draft_reply) when you are unsure, a fact is missing, or the buyer wants something only the owner decides (discounts, returns, refunds, complaints). If the owner does not answer within the holding delay set for the shop, the buyer gets a short holding message (none when send_holding_message is false). ' +
        'Returns escalated | stale (a person already answered: nothing to do) | held (the owner is typing there: skip it) | paused (stop) | invalid.',
      inputSchema: {
        conversation_id: Id,
        category: z.string().min(1).max(40),
        reason: z.string().min(1).max(500),
        draft_reply: z.string().max(5000).nullable(),
        send_holding_message: z.boolean().optional(),
      },
    },
    ({ conversation_id, category, reason, draft_reply, send_holding_message }) =>
      onAutopilot(conversation_id) ? ok(AUTOPILOT) : ok(d.replies.escalate({ conversationId: conversation_id, category, reason, draftReply: draft_reply, sendHoldingMessage: send_holding_message })),
  );

  server.registerTool(
    'mark_handled',
    { description: 'No reply needed (for example the buyer only said "ok cảm ơn"). The conversation comes back if the buyer writes again.', inputSchema: { conversation_id: Id, note: z.string().max(500).optional() } },
    ({ conversation_id, note }) => ok(onAutopilot(conversation_id) ? AUTOPILOT : d.replies.markHandled(conversation_id, note)),
  );

  server.registerTool(
    'propose_handbook_update',
    {
      description: 'Suggest an addition to a handbook (scope: global, platform:<platform> or shop:<shop id>). The operator reviews it; nothing changes until they accept.',
      inputSchema: { scope: HandbookScopeSchema, text: z.string().min(1).max(5000), reason: z.string().min(1).max(500) },
    },
    ({ scope, text, reason }) => ok({ proposalId: d.handbooks.propose(scope as Parameters<typeof d.handbooks.propose>[0], text, reason) }),
  );
}
