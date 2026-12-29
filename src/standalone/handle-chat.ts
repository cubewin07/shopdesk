import type { Message, SendResult } from '../connectors/types';
import { checkContent } from '../core/policy/guard';
import { checkSensitivity } from '../core/policy/sensitivity';
import { finalAction, parseDecision, type ClaudeRun } from './decision';
import type { ChatJob } from './prompt';
import { explainSendError } from './send-error';

export type Outcome = 'already_answered' | 'draft' | 'sent' | 'escalated' | 'send_failed' | 'skipped';

export interface HandleChatDeps {
  /** Off: nothing reaches the buyer; replies go to Telegram as drafts. */
  send: boolean;
  /** The newest messages of the conversation, oldest first (ShopManager). */
  getMessages(localId: string): Promise<Message[]>;
  /** ShopManager send; the connector re-reads the thread and refuses a stale reply. */
  sendText(localId: string, text: string): Promise<SendResult>;
  /** ShopManager product card (Shopee); checks the product is this shop's. Absent: no cards. */
  sendCard?(localId: string, productId: string): Promise<SendResult>;
  /** One headless Claude run with the prompt for this job. */
  runClaude(job: ChatJob, thread: Message[]): Promise<ClaudeRun>;
  /** Tells the owner. With a card, the owner can send the draft (button) or his own text (reply). */
  telegram(text: string, card?: { job: ChatJob; draft: string; productIds: string[] }): Promise<void>;
  log(msg: string): void;
  now(): Date;
  /** True when this buyer message was already handled (one Claude run per buyer message). */
  alreadyHandled?(lastBuyerMessageId: string): boolean;
}

const PLATFORM_NAME = { shopee: 'Shopee', tiktok: 'TikTok' } as const;
const HUMAN: Message['sender'][] = ['buyer', 'seller_human', 'seller_ai'];
const MAX_CARDS = 3;
const STALE = new Set(['stale_shop_replied', 'stale_buyer_wrote']);

/**
 * One waiting buyer: check the thread, let Claude decide, apply ShopDesk's gate and guard (which may
 * only make it safer), then send (send mode) or tell the owner on Telegram.
 */
export async function handleChat(job: ChatJob, d: HandleChatDeps): Promise<{ outcome: Outcome; lastBuyerMessageId?: string }> {
  const thread = await d.getMessages(job.localId);
  const human = thread.filter((m) => HUMAN.includes(m.sender));
  const last = human.at(-1);
  if (!last || last.sender !== 'buyer' || d.alreadyHandled?.(last.platformMessageId)) return { outcome: 'already_answered' };
  const lastShop = Math.max(...human.map((m, i) => (m.sender === 'buyer' ? -1 : i)));
  const buyerTexts = human
    .slice(lastShop + 1)
    .map((m) => m.text ?? '')
    .filter(Boolean);
  const tag = `${PLATFORM_NAME[job.platform]} · ${job.shopName}`;
  const base = { lastBuyerMessageId: last.platformMessageId };
  if (isRepeatAlreadyAnswered(human)) {
    d.log(`${tag}: khách lặp lại tin shop đã trả lời (tin tự động), bỏ qua`);
    return { outcome: 'skipped', ...base };
  }

  const run = await d.runClaude(job, thread);
  const decision = run.isError ? null : parseDecision(run.text);
  d.log(`${tag}: Claude ${decision ? decision.action : 'no answer'}${usageNote(run)}`);
  if (!decision) {
    await d.telegram(escalationText({ tag, buyerName: job.buyerName, buyerTexts, why: 'Claude không đọc được cuộc chat này' }), { job, draft: '', productIds: [] });
    return { outcome: 'escalated', ...base };
  }

  const gate = checkSensitivity({ mode: 'auto', buyerTexts, linkedOrderStatuses: [] });
  const guard = checkContent({ platform: job.platform, text: decision.reply, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: last.sentAt, now: d.now() });
  const final = finalAction(decision, gate, guard);
  const cards = [...new Set(decision.productIds)].slice(0, MAX_CARDS);
  const draft = `${decision.reply.trim() ? `\nNháp: ${decision.reply.trim()}` : ''}${cards.length ? `\n+ thẻ sản phẩm: ${cards.join(', ')}` : ''}`;

  if (final.action === 'skip') return { outcome: 'skipped', ...base };
  if (final.action === 'escalate') {
    const why = [decision.reason, final.why].filter(Boolean).join('; ');
    await d.telegram(escalationText({ tag, buyerName: job.buyerName, buyerTexts, summary: decision.summary, why, draft: decision.reply, productIds: cards }), {
      job,
      draft: decision.reply.trim(),
      productIds: cards,
    });
    return { outcome: 'escalated', ...base };
  }
  if (!d.send) {
    await d.telegram(`📝 NHÁP (chưa gửi) ${tag}: khách ${job.buyerName} – ${decision.summary || 'hỏi'}.${draft}`);
    return { outcome: 'draft', ...base };
  }
  const reply = decision.reply.trim();
  const sent = await d.sendText(job.localId, reply).catch((e: unknown): SendResult => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  if (!sent.ok) {
    d.log(`${tag}: không gửi được (${sent.error})`);
    // Stale: the shop already answered, or the buyer's newer message gets its own run. Anything else
    // leaves the buyer without an answer, and this message is never run again: the owner must know.
    if (!STALE.has(sent.error)) {
      const { maybeSent } = explainSendError(sent.error);
      // No ✅ button (empty draft) when the reply may be out already: it could reach the buyer twice.
      await d.telegram(sendFailedText({ tag, buyerName: job.buyerName, buyerTexts, error: sent.error, reply, productIds: cards }), { job, draft: maybeSent ? '' : reply, productIds: cards });
    }
    return { outcome: 'send_failed', ...base };
  }
  const failed: string[] = [];
  for (const productId of d.sendCard ? cards : []) {
    const card = await d.sendCard!(job.localId, productId);
    if (!card.ok) {
      d.log(`${tag}: không gửi được thẻ sản phẩm ${productId} (${card.error})`);
      failed.push(productId);
    }
  }
  if (failed.length) {
    await d.telegram(
      [`⚠️ CHƯA GỬI ĐƯỢC THẺ SẢN PHẨM`, `${tag} · khách ${job.buyerName}`, '', `Shop đã trả lời khách nhưng AutoShopee không gửi được thẻ sản phẩm ${failed.join(', ')}.`, '', '👉 Anh gửi thẻ tay trong Shop Manager, hoặc trả lời (reply) tin này để nhắn khách.'].join('\n'),
      { job, draft: '', productIds: failed },
    );
  }
  return { outcome: 'sent', ...base };
}

const norm = (t: string | null) => (t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The buyer's newest message repeats, word for word, a buyer message the shop has already answered
 * after it: typically another shop's chat auto-reply. Nothing new to answer.
 */
function isRepeatAlreadyAnswered(human: Message[]): boolean {
  const last = human.at(-1)!;
  const text = norm(last.text);
  if (!text) return false;
  return human.slice(0, -1).some((m, i, all) => m.sender === 'buyer' && norm(m.text) === text && all.slice(i + 1).some((x) => x.sender !== 'buyer'));
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

const buyerLines = (texts: string[]) => (texts.length ? ['Khách nhắn:', ...texts.slice(-3).map((t) => `• ${clip(t.trim().replace(/\s+/g, ' '), 300)}`), ''] : []);

/** The owner's Telegram card for a reply that was ready but did not go out (or may not have). */
export function sendFailedText(e: { tag: string; buyerName: string; buyerTexts: string[]; error: string; reply: string; productIds: string[] }): string {
  const { why, todo, maybeSent } = explainSendError(e.error);
  return [
    maybeSent ? '⚠️ CHƯA CHẮC ĐÃ GỬI CHO KHÁCH' : '⚠️ CHƯA GỬI ĐƯỢC CHO KHÁCH',
    `${e.tag} · khách ${e.buyerName}`,
    '',
    ...buyerLines(e.buyerTexts),
    `Vì sao: ${why}.`,
    '',
    'Tin định gửi:',
    e.reply,
    ...(e.productIds.length ? [`+ thẻ sản phẩm: ${e.productIds.join(', ')}`] : []),
    '',
    `👉 ${todo}`,
    maybeSent ? 'Nếu khách chưa nhận, trả lời (reply) tin này để gửi lại.' : 'Xong bấm "✅ Gửi gợi ý" để gửi lại, hoặc trả lời (reply) tin này để gửi nội dung khác.',
  ].join('\n');
}

/** The owner's Telegram card for a chat Claude may not answer alone. Plain text, one fact per line. */
export function escalationText(e: { tag: string; buyerName: string; buyerTexts: string[]; summary?: string; why: string; draft?: string; productIds?: string[] }): string {
  const lines = ['🔔 CẦN ANH XỬ LÝ', `${e.tag} · khách ${e.buyerName}`, ''];
  lines.push(...buyerLines(e.buyerTexts));
  if (e.summary?.trim()) lines.push(`Khách muốn: ${e.summary.trim()}`);
  lines.push(`Vì sao chưa tự trả lời: ${e.why || 'cần anh xem'}`);
  if (e.draft?.trim()) lines.push('', 'Gợi ý trả lời (chưa gửi):', e.draft.trim());
  if (e.productIds?.length) lines.push(`+ thẻ sản phẩm: ${e.productIds.join(', ')}`);
  lines.push('', e.draft?.trim() ? '👉 Bấm "✅ Gửi gợi ý" để gửi, hoặc trả lời (reply) tin này để gửi nội dung khác.' : '👉 Trả lời (reply) tin này để gửi cho khách.');
  return lines.join('\n');
}

function usageNote(run: ClaudeRun): string {
  const parts = [
    run.costUsd === undefined ? null : '$' + run.costUsd.toFixed(3),
    run.tokens === undefined ? null : `${(run.tokens / 1000).toFixed(1)}k token`,
    run.turns === undefined ? null : `${run.turns} bước`,
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(' · ')})` : '';
}
