import type { Detection } from '../../connectors/sapo/detection';

export interface RouteTarget {
  shopId: string;
  platform: 'shopee' | 'tiktok';
  /** Platform shop id (Shopee sellerId); null when ShopManager hides it (TikTok). */
  sellerId: string | null;
  /** since: when the buyer wrote; false also when the chat is there but that message isn't yet. */
  connector: { detect(platformConversationId: string, since?: string): Promise<boolean> };
}

export interface DetectionRouterOptions {
  targets: () => RouteTarget[];
  onUnmatched: (d: Detection) => void;
  /** Wait this long after the last buyer message of a burst (buyer still typing). */
  debounceMs?: number;
  /** Delays between tries when ShopManager doesn't have the conversation yet. */
  retryDelaysMs?: number[];
  /** The same for TikTok only. */
  tiktokRetryDelaysMs?: number[];
  /** Sapo TikTok page id → shopId, learned from matches; pass a stored one to keep it over restarts. */
  tiktokPages?: Map<string, string>;
  setTimer?: (fn: () => void, ms: number) => () => void;
  log?: (msg: string, details?: unknown) => void;
}

const DEBOUNCE_MS = 20_000;
const RETRY_DELAYS_MS = [120_000, 300_000];

const defaultTimer = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/**
 * Sapo detections → the ShopManager shop that owns the conversation. Shopee is matched on the
 * sellerId (= Sapo's facebook_page_id); TikTok on whichever TikTok shop finds the conversation,
 * remembered per Sapo page. A conversation ShopManager can't find is retried, then reported once.
 */
export class DetectionRouter {
  private readonly pending = new Map<string, { d: Detection; cancel: () => void }>();
  private readonly tiktokPage: Map<string, string>;
  private readonly timer: (fn: () => void, ms: number) => () => void;
  private disposed = false;

  constructor(private readonly o: DetectionRouterOptions) {
    this.timer = o.setTimer ?? defaultTimer;
    this.tiktokPage = o.tiktokPages ?? new Map();
  }

  route(d: Detection): void {
    if (this.disposed) return;
    const key = `${d.platform}:${d.channelConversationId}`;
    // Ids and text stay out of the log: the platform alone is enough to trace a live run.
    this.o.log?.('sapo detection received', { platform: d.platform });
    this.pending.get(key)?.cancel();
    const cancel = this.timer(() => {
      this.pending.delete(key);
      void this.attempt(d, 0);
    }, this.o.debounceMs ?? DEBOUNCE_MS);
    this.pending.set(key, { d, cancel });
  }

  dispose(): void {
    this.disposed = true;
    for (const p of this.pending.values()) p.cancel();
    this.pending.clear();
  }

  private async attempt(d: Detection, tryNo: number): Promise<void> {
    if (this.disposed) return;
    const candidates = this.candidates(d);
    if (candidates.length === 0) {
      this.o.onUnmatched(d);
      return;
    }
    for (const t of candidates) {
      let found = false;
      try {
        found = await t.connector.detect(d.channelConversationId, d.at);
      } catch (e) {
        this.o.log?.('shopmanager detect failed', { shopId: t.shopId, error: String(e) });
      }
      if (found) {
        this.o.log?.('sapo detection matched', { platform: d.platform, shopId: t.shopId, attempt: tryNo + 1 });
        if (d.platform === 'tiktok') this.tiktokPage.set(d.channelPageId, t.shopId);
        return;
      }
    }
    const delays = (d.platform === 'tiktok' ? this.o.tiktokRetryDelaysMs : undefined) ?? this.o.retryDelaysMs ?? RETRY_DELAYS_MS;
    const delay = delays[tryNo];
    this.o.log?.('sapo detection not in ShopManager yet', { platform: d.platform, conversationId: d.channelConversationId, attempt: tryNo + 1, retryInMs: delay ?? null });
    if (delay === undefined) {
      this.o.onUnmatched(d);
      return;
    }
    const key = `retry:${d.platform}:${d.channelConversationId}`;
    const cancel = this.timer(() => {
      this.pending.delete(key);
      void this.attempt(d, tryNo + 1);
    }, delay);
    this.pending.set(key, { d, cancel });
  }

  private candidates(d: Detection): RouteTarget[] {
    const all = this.o.targets().filter((t) => t.platform === d.platform);
    if (d.platform === 'shopee') return all.filter((t) => t.sellerId === d.channelPageId);
    const cached = this.tiktokPage.get(d.channelPageId);
    const hit = cached ? all.find((t) => t.shopId === cached) : undefined;
    return hit ? [hit] : all;
  }
}
