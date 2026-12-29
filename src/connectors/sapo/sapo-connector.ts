import type { OnlinePlatform } from '../../core/domain';
import { NotImplementedError } from '../registry';
import type { Conversation, Message, PlatformConnector, SendResult, SessionState, ShopContext } from '../types';
import type { SapoHub } from './hub';

const SAPO_URL = 'https://sapo-socials.sapoapps.vn/';
const MAX_MESSAGES_PER_CONVERSATION = 50;

/**
 * One Sapo page (a Shopee or TikTok shop connected in Sapo Chat OmniAI) as a ShopDesk connector.
 * Reads come from the extension's live feed; there is no backfill request to Sapo. Sends go through
 * the hub to the extension (or nowhere, in dry run). Only ConnectorHost's outbox calls sendText.
 */
export class SapoConnector implements PlatformConnector {
  readonly platform: OnlinePlatform;
  readonly urls = { login: SAPO_URL, home: SAPO_URL, chat: SAPO_URL };
  private readonly conversations = new Map<string, Conversation>();
  private readonly messages = new Map<string, Message[]>();
  private unregister: (() => void) | null = null;

  constructor(
    private readonly hub: SapoHub,
    private readonly shop: { platform: OnlinePlatform; sapoPageId: string },
  ) {
    this.platform = shop.platform;
  }

  attach(ctx: ShopContext): Promise<void> {
    this.unregister = this.hub.register(this.shop.sapoPageId, {
      onEvent: (e) => {
        if (e.type !== 'inbox') return;
        this.conversations.set(e.conversation.platformConversationId, e.conversation);
        ctx.emit({ type: 'conversation.updated', conversation: e.conversation });
        for (const m of e.messages) {
          const list = [...(this.messages.get(m.platformConversationId) ?? []).filter((x) => x.platformMessageId !== m.platformMessageId), m];
          this.messages.set(m.platformConversationId, list.slice(-MAX_MESSAGES_PER_CONVERSATION));
          ctx.emit({ type: m.sender === 'buyer' ? 'message.received' : 'message.sent', message: m });
        }
      },
    });
    return Promise.resolve();
  }

  detach(): Promise<void> {
    this.unregister?.();
    this.unregister = null;
    return Promise.resolve();
  }

  getSessionState(): Promise<SessionState> {
    return Promise.resolve('ok');
  }

  getShopIdentity(): Promise<{ platformShopId: string; name: string }> {
    return Promise.reject(new NotImplementedError('sapo.getShopIdentity'));
  }

  listConversations(opts: { limit?: number }): Promise<Conversation[]> {
    return Promise.resolve([...this.conversations.values()].slice(-(opts.limit ?? 50)));
  }

  getMessages(conversationId: string, opts: { limit?: number } = {}): Promise<Message[]> {
    return Promise.resolve((this.messages.get(conversationId) ?? []).slice(-(opts.limit ?? 30)));
  }

  sendText(conversationId: string, text: string): Promise<SendResult> {
    return this.hub.requestSend({ pageId: this.shop.sapoPageId, conversationId, text });
  }

  listOrders(_opts: { limit?: number }): Promise<never> {
    return Promise.reject(new NotImplementedError('sapo.listOrders'));
  }

  getOrder(_platformOrderId: string): Promise<never> {
    return Promise.reject(new NotImplementedError('sapo.getOrder'));
  }

  listProducts(_opts: { limit?: number }): Promise<never> {
    return Promise.reject(new NotImplementedError('sapo.listProducts'));
  }
}
