import type { OrderStatus } from '../connectors/types';
import type { Platform } from '../core/domain';
import type { Escalation } from '../core/escalations/escalations-store';
import { categoryLabel, orderStatus, platformBadge, platformName, reasonLabels } from '../shared/labels.vi';
import { tg } from './strings.vi';

export interface OrderSummary {
  platformOrderId: string;
  status: OrderStatus;
  total: number;
  items: string;
}

export interface CardData {
  escalation: Escalation;
  shopName: string;
  platform: Platform;
  /** `sapo`: the shop is reached through the Sapo inbox. */
  source?: 'native' | 'sapo';
  buyerName: string;
  buyerTexts: string[];
  orders: OrderSummary[];
  /** The owner already turned this answer into a handbook proposal. */
  remembered?: boolean;
}

export type InlineKeyboard = { text: string; data: string }[][];

const MAX_CARD = 4000;

/** Angry buyers, refunds and complaints: the owner should see these first (owner's request, 2026-12-12). */
const URGENT = new Set(['urgent', 'complaints', 'returns', 'reputation']);
const URGENT_TEMPLATES = new Set(['template:loi', 'template:mop', 'template:troc', 'template:tuchoinhan', 'template:datrahang']);
export const isUrgent = (e: Pick<Escalation, 'category' | 'reason'>): boolean =>
  URGENT.has(e.category) || URGENT_TEMPLATES.has(e.category) || e.reason.split(',').some((r) => URGENT.has(r.trim()));
const MAX_BUYER_LINES = 10;
const MAX_LINE = 300;

export const escapeHtml = (s: string): string => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s);
const money = (n: number): string => `${new Intl.NumberFormat('vi-VN').format(n)}đ`;

/** Escaped text of `raw`, shortened (with …) until it is at most `budget` characters. */
function fitText(raw: string, budget: number): string {
  let n = raw.length;
  let out = escapeHtml(raw);
  while (out.length > budget && n > 0) {
    n = Math.floor(n * 0.9);
    out = escapeHtml(cut(raw, n));
  }
  return out.length > budget ? '…' : out;
}

/** An escalation as a Telegram card (spec §6.7): HTML text plus inline buttons. */
export function renderCard(d: CardData): { text: string; keyboard: InlineKeyboard | null } {
  const e = d.escalation;
  const head = [
    `${isUrgent(e) ? '🚨 ' : ''}${platformBadge[d.platform]} ${platformName[d.platform]}${d.source === 'sapo' ? ' (qua Sapo)' : ''} · <b>${escapeHtml(d.shopName)}</b> · ${escapeHtml(d.buyerName)}`,
    `🏷 ${escapeHtml(categoryLabel(e.category))} — ${escapeHtml(reasonLabels(e.reason))}`,
  ];
  if (e.holdingSent) head.push(tg.card.holdingSent);
  else if (e.status === 'pending' && e.holdingDueAt) head.push(tg.card.holdingDue(new Date(e.holdingDueAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })));
  const orders = d.orders.map((o) => `📦 #${escapeHtml(o.platformOrderId)} · ${orderStatus[o.status]} · ${money(o.total)} · ${escapeHtml(cut(o.items, 120))}`);
  let buyer = d.buyerTexts.slice(-MAX_BUYER_LINES).map((t) => `• ${escapeHtml(cut(t.replace(/\s+/g, ' '), MAX_LINE))}`);
  if (buyer.length === 0) buyer = [`• ${tg.card.noBuyerText}`];
  const outcome = e.status === 'pending' ? [] : ['', `<b>${tg.outcome[e.status]}</b>`];

  const assemble = (draft: string, owner: string | null) =>
    [...head, '', tg.card.buyerSaid, ...buyer, ...orders, '', tg.card.draft, draft, ...outcome, ...(owner === null ? [] : [tg.card.ownerText, owner])].join('\n');

  const rawDraft = e.draftText ?? '';
  const rawOwner = e.status === 'sent_edited' || e.status === 'instructed' ? (e.ownerText ?? '') : null;
  const draftOf = (budget: number) => (rawDraft ? fitText(rawDraft, budget) : tg.card.noDraft);
  // Drop older buyer lines first, then shorten the draft and the owner's text to fit.
  while (buyer.length > 1 && assemble('', rawOwner === null ? null : '').length + rawDraft.length + (rawOwner?.length ?? 0) > MAX_CARD) buyer = buyer.slice(1);
  const fixed = assemble('', rawOwner === null ? null : '').length;
  const room = Math.max(MAX_CARD - fixed, 20);
  const ownerPart = rawOwner === null ? null : fitText(rawOwner, Math.floor(room / 2));
  const text = assemble(draftOf(room - (ownerPart?.length ?? 0)), ownerPart);

  return { text, keyboard: keyboardFor(d) };
}

function keyboardFor(d: CardData): InlineKeyboard | null {
  const { id, status, draftText } = d.escalation;
  const b = tg.buttons;
  if (status === 'pending') {
    const first = draftText?.trim() ? [{ text: b.send, data: `a:send:${id}` }] : [];
    return [
      [...first, { text: b.edit, data: `a:edit:${id}` }],
      [
        { text: b.instruct, data: `a:instr:${id}` },
        { text: b.ignore, data: `a:ign:${id}` },
      ],
    ];
  }
  if ((status === 'sent_edited' || status === 'instructed') && !d.remembered) return [[{ text: b.remember, data: `a:mem:${id}` }]];
  return null;
}
