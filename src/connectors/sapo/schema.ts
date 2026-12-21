import { z } from 'zod';

// Shapes of Sapo Chat OmniAI `social_notification` payloads (docs/sapo-layout.md §3).
// Only the fields ShopDesk reads are declared; anything else passes through untouched.

const id = z.union([z.string().min(1), z.number()]).transform(String);
const time = z.number().nonnegative().optional();

export const SapoMessageSchema = z.object({
  id,
  content: z.string().nullish(),
  type: z.string().nullish(),
  facebook_sender_id: id,
  facebook_created_on: time,
  channel_created_on: time,
});

export const SapoInboxSchema = z.object({
  type: z.literal('new_update_inbox_msg'),
  conversation: z.object({
    id,
    page_id: id,
    facebook_page_id: id,
    facebook_user_id: id,
    channel_conversation_id: id.nullish(),
    facebook_user_name: z.string().nullish(),
    account_name: z.string().nullish(),
    channel_type: z.string(),
    unread_count: z.number().int().nonnegative().nullish(),
  }),
  messages: z.array(SapoMessageSchema),
});

export const SapoSentSchema = z.object({
  type: z.literal('post_inbox_msg'),
  id_fake: id.nullish(),
  message_id: id.nullish(),
  status: z.string().nullish(),
  conversation_id: id,
  page_id: id.nullish(),
  message: z.string().nullish(),
  facebook_exception_message: z.string().nullish(),
});
