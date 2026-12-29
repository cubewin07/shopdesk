import type { Sender } from '../../connectors/types';

/** Who a shop message is from. `holding` is the "please wait" message: the buyer still has no answer. */
export type ReplyAuthor = 'claude' | 'people' | 'holding';

export interface ShopMessage {
  platformMessageId: string;
  sender: Sender;
  text: string | null;
  /** Epoch ms. */
  at: number;
}

/** A reply ShopDesk sent, or may have sent, to the same chat. */
export interface SentRow {
  platformMessageId: string | null;
  text: string;
  author: ReplyAuthor;
  createdAt: number;
  sentAt: number | null;
}

const MINUTE = 60_000;
/** The platform's clock and this Mac's may differ. */
const SKEW = 2 * MINUTE;
/** A send that was never confirmed can show up in the chat until this long after it was written. */
const UNCONFIRMED = 24 * 60 * MINUTE;

/** Some sources send an accent as a character of its own. */
const squash = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Who wrote each of a chat's shop messages, both lists oldest first. Platforms label every one of them as
 * a person's, so each is matched to what ShopDesk sent: by the platform's id, else by the same text at the
 * right time, because some sources return an id of their own making. One sent row explains one message, so
 * a person who types the same sentence again is still a person.
 */
export function authorsOf(messages: readonly ShopMessage[], sent: readonly SentRow[]): ReplyAuthor[] {
  const byId = new Map(sent.flatMap((r) => (r.platformMessageId ? [[r.platformMessageId, r] as const] : [])));
  const used = new Set(messages.flatMap((m) => byId.get(m.platformMessageId) ?? []));
  return messages.map((m) => {
    const row = byId.get(m.platformMessageId) ?? sent.find((r) => !used.has(r) && sameMessage(m, r));
    if (row) used.add(row);
    return row?.author ?? (m.sender === 'seller_ai' ? 'claude' : 'people');
  });
}

const sameMessage = (m: ShopMessage, r: SentRow): boolean =>
  m.text !== null && m.at >= r.createdAt - SKEW && m.at <= (r.sentAt === null ? r.createdAt + UNCONFIRMED : r.sentAt + SKEW) && squash(m.text) === squash(r.text);
