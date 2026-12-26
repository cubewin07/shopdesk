import type { Detection } from '../connectors/sapo/detection';

const REMIND_MS = 2 * 3_600_000;
/** Sapo shows TikTok's automatic replies like a person's; one this soon after the buyer doesn't count. */
const AUTO_REPLY_MS = 5_000;

/**
 * TikTok chats Sapo saw but AutoShopee doesn't have (it seems to sync only closed TikTok chats), so
 * the runner can't read or answer them: the owner is told to answer in TikTok. Never falls back to
 * Sapo for the content, so the alert can only name the shop and the time.
 */
export class MissedChats {
  private readonly toldAt = new Map<string, number>();
  /** When the shop last wrote in each chat. */
  private readonly answeredAt = new Map<string, number>();

  constructor(private readonly o: { tell(text: string): Promise<void>; shopName(channelPageId: string): string | undefined; now(): number }) {}

  missed(d: Detection): void {
    if (d.platform !== 'tiktok') return;
    // The shop answered while AutoShopee was still being tried (about 40 s): nobody is waiting.
    if ((this.answeredAt.get(d.channelConversationId) ?? 0) >= Date.parse(d.at) + AUTO_REPLY_MS) return;
    const told = this.toldAt.get(d.channelConversationId);
    if (told !== undefined && this.o.now() - told < REMIND_MS) return;
    this.toldAt.set(d.channelConversationId, this.o.now());
    const time = new Date(d.at).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit' });
    void this.o.tell(
      `📩 KHÁCH TIKTOK CHỜ TRẢ LỜI\nShop: ${this.o.shopName(d.channelPageId) ?? 'TikTok Shop (chưa rõ shop nào)'}\nLúc: ${time}\n\nAutoShopee chưa có tin này nên bot không đọc và không trả lời được.\n\n👉 Mở TikTok Shop → Tin nhắn để trả lời khách.\n(Trả lời vào tin Telegram này sẽ không gửi tới khách.)`,
    );
  }

  /** The shop wrote in this chat (seen in Sapo): the next missed buyer message is a new wait. */
  shopAnswered(channelConversationId: string, at: string): void {
    this.answeredAt.set(channelConversationId, Math.max(this.answeredAt.get(channelConversationId) ?? 0, Date.parse(at)));
    this.toldAt.delete(channelConversationId);
  }
}
