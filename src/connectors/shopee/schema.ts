import { z } from 'zod';

/** One socket.io `"message"` event as the chat worker forwards it (docs/platforms/shopee.md → Q3). */
export const PushFrameSchema = z
  .object({
    message_type: z.string(),
    message_content: z.string(),
  })
  .passthrough();

const Id = z.union([z.number(), z.string()]).transform(String);

/** The fields of a chat message ShopDesk uses; the rest is ignored. */
export const PushChatMessageSchema = z
  .object({
    id: z.string().min(1),
    conversation_id: z.string().min(1),
    from_id: Id,
    to_id: Id,
    from_user_name: z.string(),
    to_user_name: z.string(),
    type: z.string(),
    content: z.unknown(),
    created_timestamp: z.number(),
    send_by_yourself: z.boolean(),
    chat_bot_info: z.object({ triggerd_by_server: z.boolean().optional() }).passthrough().nullish(),
    is_chatbot_session: z.boolean().nullish(),
    faq_info: z.object({ is_faq_reply: z.boolean().optional() }).passthrough().nullish(),
  })
  .passthrough();
export type PushChatMessage = z.infer<typeof PushChatMessageSchema>;

export const PushNotificationSchema = z.object({ type: z.string(), conversation_id: z.string().optional() }).passthrough();
