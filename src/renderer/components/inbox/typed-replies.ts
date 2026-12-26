/** Replies the owner has started typing, per conversation, so leaving a chat never loses them. In memory only. */
const typed = new Map<string, string>();

export const typedReply = (conversationId: string): string => typed.get(conversationId) ?? '';

export function keepTypedReply(conversationId: string, text: string): void {
  if (text.trim()) typed.set(conversationId, text);
  else typed.delete(conversationId);
}
