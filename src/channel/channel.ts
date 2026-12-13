import type { FeedEvent } from '../core/replies/event-feed';

export interface ChannelNotification {
  content: string;
  /** Claude Code shows these as attributes of the <channel> tag; keys must be identifiers. */
  meta: Record<string, string>;
}

/** One duty-feed event as a channel notification: a short instruction plus ids to act on. */
export function toChannelNotification(e: FeedEvent): ChannelNotification {
  switch (e.kind) {
    case 'buyer_message':
      return { content: 'New buyer message. Call list_conversations with filter "needs_reply" and answer.', meta: { kind: e.kind, shop_id: e.shopId, conversation_id: e.conversationId } };
    case 'owner_instruction':
      return {
        content: `The owner answered an escalation. Re-read the conversation with get_conversation, then reply following this instruction (the owner speaking, not the buyer): ${e.text}`,
        meta: { kind: e.kind, escalation_id: e.escalationId, conversation_id: e.conversationId },
      };
    case 'escalation_resolved':
      return { content: `Escalation ${e.status}. Nothing to send unless the conversation still needs a reply.`, meta: { kind: e.kind, escalation_id: e.escalationId, conversation_id: e.conversationId, status: e.status } };
    case 'delivery_failed':
      return { content: `A reply could not be delivered (${e.reason}). Do not resend on your own; the owner is told.`, meta: { kind: e.kind, conversation_id: e.conversationId, reason: e.reason } };
    case 'session_alert':
      return { content: `A shop needs attention (session ${e.state}). Nothing to send.`, meta: { kind: e.kind, shop_id: e.shopId, state: e.state } };
    case 'paused':
      return { content: e.paused ? 'ShopDesk paused Claude: stop replying until resumed.' : 'ShopDesk resumed: answer conversations that need a reply.', meta: { kind: e.kind, paused: String(e.paused) } };
  }
}

/** The `data:` payloads of a server-sent-events stream. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let end: number;
    while ((end = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, end);
      buf = buf.slice(end + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (data) yield data;
    }
  }
}

export interface RunChannelOptions {
  url: string;
  token: string;
  notify: (n: ChannelNotification) => Promise<void>;
  log: (msg: string) => void;
  signal?: AbortSignal;
  retryMs?: number;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
}

/** Follows ShopDesk's /events stream until aborted, reconnecting after errors or restarts. */
export async function runChannel(o: RunChannelOptions): Promise<void> {
  const fetchImpl = o.fetchImpl ?? ((url, init) => fetch(url, init));
  while (!o.signal?.aborted) {
    try {
      const res = await fetchImpl(o.url, { headers: { authorization: `Bearer ${o.token}`, accept: 'text/event-stream' }, signal: o.signal });
      if (!res.ok || !res.body) {
        o.log(`ShopDesk refused the event stream (${res.status}). Check SHOPDESK_TOKEN and that ShopDesk is running.`);
      } else {
        for await (const data of readSse(res.body)) {
          try {
            await o.notify(toChannelNotification(JSON.parse(data) as FeedEvent));
          } catch (e) {
            o.log(`skipped an event: ${String(e)}`);
          }
        }
      }
    } catch (e) {
      if (o.signal?.aborted) return;
      o.log(`event stream lost: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (o.signal?.aborted) return;
    await new Promise((r) => setTimeout(r, o.retryMs ?? 3000));
  }
}
