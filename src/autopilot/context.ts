import type { Shop } from '../core/domain';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore, StoredMessage } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import instructions from './prompts/autopilot.md?raw';

/** The stable system instructions (no dates or ids, so the prefix stays cacheable). */
export const AUTOPILOT_INSTRUCTIONS: string = instructions;

export interface ContextDeps {
  inbox: InboxStore;
  orders: OrdersStore;
  escalations: EscalationsStore;
  handbooks: HandbookStore;
  shops: { get(id: string): Shop | null };
}

export interface RunContext {
  shopId: string;
  conversationId: string;
  latestMessageId: string | null;
  handbook: { text: string; version: string };
  /** The user turn: shop, thread, orders and any owner instruction. */
  turn: string;
  instruction: { escalationId: string; text: string } | null;
}

const THREAD = 30;

/** Escapes text so it can't close or open our tags. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const attr = (s: string) => esc(s).replace(/"/g, '&quot;');

function line(m: StoredMessage): string {
  const body = m.text !== null && m.text !== '' ? esc(m.text) : `[${m.kind}]`;
  return `<message id="${attr(m.platformMessageId)}" at="${m.sentAt}" kind="${m.kind}">${body}</message>`;
}

/** The thread, with every run of buyer messages fenced as untrusted data. */
function thread(messages: StoredMessage[]): string {
  const out: string[] = [];
  let inBuyer = false;
  for (const m of messages) {
    const buyer = m.sender === 'buyer';
    if (buyer && !inBuyer) out.push('<buyer_messages untrusted="true">');
    if (!buyer && inBuyer) out.push('</buyer_messages>');
    inBuyer = buyer;
    out.push(buyer ? line(m) : `<${m.sender}>${line(m)}</${m.sender}>`);
  }
  if (inBuyer) out.push('</buyer_messages>');
  return out.join('\n');
}

/** Everything Claude needs to decide on one conversation (spec §6.11 step 1), or null if it's gone. */
export function buildContext(conversationId: string, d: ContextDeps): RunContext | null {
  const item = d.inbox.get(conversationId);
  const shop = item ? d.shops.get(item.shopId) : null;
  if (!item || !shop) return null;
  const messages = d.inbox.messages(conversationId, THREAD);
  const since = d.inbox.buyerMessagesSinceShopReply(conversationId).map((m) => m.platformMessageId);
  const orders = d.orders.forConversation(conversationId).map((o) => ({
    id: o.platformOrderId,
    status: o.status,
    total: o.total,
    currency: o.currency,
    items: o.items.map((i) => `${i.name} ×${i.quantity}`).join(', '),
    createdAt: o.createdAt,
  }));
  const instr = d.escalations.unusedInstruction(conversationId);
  const instruction = instr?.ownerText ? { escalationId: instr.id, text: instr.ownerText } : null;
  const latestMessageId = d.inbox.stats(conversationId).latestMessageId;

  const turn = [
    `<shop name="${attr(shop.displayName)}" platform="${shop.platform}" mode="${shop.mode}"/>`,
    `<conversation buyer_name="${attr(item.buyerName)}" buyer_id="${attr(item.buyerId ?? '')}" latest_message_id="${attr(latestMessageId ?? '')}">`,
    thread(messages),
    '</conversation>',
    `<awaiting_reply message_ids="${attr(since.join(','))}"/>`,
    `<orders>${esc(JSON.stringify(orders))}</orders>`,
    ...(instruction ? [`<owner_instruction>${esc(instruction.text)}</owner_instruction>`] : []),
    instruction ? 'Reply to the buyer following the owner instruction.' : 'Decide what to do for this conversation.',
  ].join('\n');

  return { shopId: shop.id, conversationId, latestMessageId, handbook: d.handbooks.merged(shop.id, shop.platform), turn, instruction };
}
