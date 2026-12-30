import type { Sender } from '../../connectors/types';
import type { OutboxOrigin } from './outbox';

export interface ThreadMessage {
  platformMessageId: string;
  sender: Sender;
  text: string | null;
}

/** An outbox row that may have reached the buyer. */
export interface ReplyRow {
  origin: OutboxOrigin;
  text: string;
  basedOnMessageId: string | null;
  platformMessageId: string | null;
}

export interface ShopReply {
  /** Position in the conversation. */
  index: number;
  byClaude: boolean;
  /** Position of the newest message its author had seen; buyer messages after it are still open. */
  covers: number;
}

export const isAi = (origin: OutboxOrigin): boolean => origin === 'ai_auto' || origin === 'ai_after_instruction';

/** Vietnamese letters can be written in two ways that look the same, so the form is evened out too. */
const squash = (text: string | null) => (text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Who wrote each shop message. Platforms label them all as a person's, ours too and sometimes before
 * the send is marked done, so the label is never trusted: a message is ours when its platform id is in
 * the outbox, or its exact text is (ShopManager returns a made-up id). One row explains one message at
 * most. No row: a person typed it on the platform. Messages and rows are oldest first.
 */
export function shopReplies(messages: readonly ThreadMessage[], rows: readonly ReplyRow[]): ShopReply[] {
  const at = new Map(messages.map((m, i) => [m.platformMessageId, i]));
  const position = (id: string | null) => (id === null ? -1 : (at.get(id) ?? -1));
  const byId = new Map<string, ReplyRow>();
  const loose: ReplyRow[] = [];
  for (const r of rows) {
    if (r.platformMessageId !== null && at.has(r.platformMessageId)) byId.set(r.platformMessageId, r);
    else loose.push(r);
  }
  return messages.flatMap((m, index) => {
    if (m.sender !== 'seller_human' && m.sender !== 'seller_ai') return [];
    let row = byId.get(m.platformMessageId);
    if (!row) {
      const n = loose.findIndex((r) => squash(r.text) === squash(m.text) && position(r.basedOnMessageId) < index);
      if (n >= 0) [row] = loose.splice(n, 1);
    }
    return [{ index, byClaude: row !== undefined && isAi(row.origin), covers: row ? position(row.basedOnMessageId) : index }];
  });
}

/** A person at the shop has answered the buyer's last message, with a reply newer than `sinceMessageId`. */
export function personAnswered(messages: readonly ThreadMessage[], rows: readonly ReplyRow[], sinceMessageId: string | null = null): boolean {
  const lastBuyer = messages.findLastIndex((m) => m.sender === 'buyer');
  const since = messages.findIndex((m) => m.platformMessageId === sinceMessageId);
  return shopReplies(messages, rows).some((r) => !r.byClaude && r.index > since && r.covers >= lastBuyer);
}
