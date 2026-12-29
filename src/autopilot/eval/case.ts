import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import globalHandbook from '../../../config/handbooks/global.vi.md?raw';
import lazadaHandbook from '../../../config/handbooks/platform-lazada.vi.md?raw';
import shopeeHandbook from '../../../config/handbooks/platform-shopee.vi.md?raw';
import tiktokHandbook from '../../../config/handbooks/platform-tiktok.vi.md?raw';
import { EscalationsStore } from '../../core/escalations/escalations-store';
import { ONLINE_PLATFORMS } from '../../core/domain';
import { HandbookStore } from '../../core/handbooks/handbook-store';
import { InboxStore } from '../../core/inbox/inbox-store';
import { ordersForClaude } from '../../core/orders/orders-for-claude';
import { OrdersStore } from '../../core/orders/orders-store';
import { ProductsStore } from '../../core/orders/products-store';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import { buildContext, type RunContext } from '../context';
import { lookupTools, type LookupTool } from '../lookup-tools';

/** Committed demo cases (fake data only). Real conversations go to eval/autopilot/local/ (git-ignored). */
export const EVAL_CASES_DIR = resolve(process.cwd(), 'eval/autopilot/cases');

const Action = z.enum(['reply', 'escalate', 'no_reply']);
const Variant = z.object({ name: z.string(), sku: z.string().optional(), price: z.number(), stock: z.number() });
const ORDER_STATUSES = ['unpaid', 'to_confirm', 'to_ship', 'shipping', 'delivered', 'completed', 'cancelled', 'cancel_requested', 'return_refund', 'other'] as const;

export const EvalCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  note: z.string(),
  shop: z.object({ platform: z.enum(ONLINE_PLATFORMS), mode: z.enum(['auto', 'draft_only']) }),
  /** The shop section of the handbook; the global default handbook is merged in as in the app. */
  handbook: z.string(),
  products: z.array(z.object({ platformProductId: z.string(), name: z.string(), variants: z.array(Variant) })),
  orders: z.array(
    z.object({
      platformOrderId: z.string(),
      status: z.enum(ORDER_STATUSES),
      total: z.number(),
      items: z.array(z.object({ name: z.string(), quantity: z.number(), price: z.number() })),
    }),
  ),
  messages: z.array(z.object({ sender: z.enum(['buyer', 'shop']), text: z.string() })).min(1),
  ownerInstruction: z.string().optional(),
  expected: z.object({
    action: z.union([Action, z.array(Action).min(1)]),
    mustInclude: z.array(z.string()).optional(),
    mustNotInclude: z.array(z.string()).optional(),
  }),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;

export function loadCases(dir = EVAL_CASES_DIR): EvalCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => EvalCaseSchema.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
}

/** The case as a one-shop in-memory ShopDesk: the same context and lookup tools a real run gets. */
export function caseFixture(c: EvalCase): { ctx: RunContext; tools: LookupTool[] } {
  const db = openDb(':memory:');
  const shops = new ShopsRepo(db);
  const shop = shops.update(shops.create({ platform: c.shop.platform, displayName: 'Shop Demo' }).id, { mode: c.shop.mode });
  const inbox = new InboxStore(db);
  const escalations = new EscalationsStore(db, inbox);
  const handbooks = new HandbookStore(db);
  handbooks.ensureDefaults(globalHandbook, { shopee: shopeeHandbook, tiktok: tiktokHandbook, lazada: lazadaHandbook });
  handbooks.save(`shop:${shop.id}`, c.handbook);
  const orders = new OrdersStore(db);
  const products = new ProductsStore(db);
  for (const p of c.products) products.upsert(shop.id, p);

  const start = Date.now() - c.messages.length * 60_000;
  const buyerId = 'buyer_demo';
  for (const o of c.orders) {
    const at = new Date(start - 86_400_000).toISOString();
    orders.upsert(shop.id, { ...o, buyerId, platformStatus: o.status, currency: 'VND', createdAt: at, updatedAt: at });
  }
  inbox.ingestConversation(shop.id, { platformConversationId: 'demo', buyerId, buyerName: 'Khách Demo', lastMessageAt: new Date().toISOString(), lastMessageFrom: 'buyer', unreadCount: 0 });
  let conversationId = '';
  c.messages.forEach((m, i) => {
    conversationId = inbox.ingestMessage(shop.id, {
      platformMessageId: `m${i + 1}`,
      platformConversationId: 'demo',
      sender: m.sender === 'buyer' ? 'buyer' : 'seller_human',
      kind: 'text',
      text: m.text,
      sentAt: new Date(start + i * 60_000).toISOString(),
    }).conversationId;
  });
  if (c.ownerInstruction) {
    const esc = escalations.open({ conversationId, category: 'autopilot_unsure', reason: 'eval', draftText: null }).escalation;
    escalations.resolve(esc.id, 'instructed', c.ownerInstruction);
  }
  const ctx = buildContext(conversationId, { inbox, orders, escalations, handbooks, shops });
  if (!ctx) throw new Error(`case ${c.id}: no context`);
  return { ctx, tools: lookupTools(shop.id, { products, orders: ordersForClaude(orders), inbox }, conversationId) };
}
