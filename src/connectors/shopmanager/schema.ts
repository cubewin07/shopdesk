import { z } from 'zod';

// Shapes of the ShopManager MCP results ShopDesk reads (seen live 2026-12-13). Only the fields used
// are declared; anything else passes through. Ids may come as numbers, so they are normalised to strings.

const id = z.union([z.string().min(1), z.number()]).transform(String);

/** One row of sm_shopee_chat_search / sm_tiktok_chat_search (Shopee says shopId, TikTok says shopDoc). */
export const SmSearchRowSchema = z
  .object({
    _id: id,
    conversationId: id,
    count: z.number().int().nonnegative().nullish(),
    lastMsg: z.string().nullish(),
    shopId: z.string().nullish(),
    shopDoc: z.string().nullish(),
    shopName: z.string().nullish(),
    timeLasted: z.string(),
    username: z.string().nullish(),
  })
  .transform((r) => ({
    localId: r._id,
    conversationId: r.conversationId,
    unread: r.count ?? 0,
    shopRef: r.shopId ?? r.shopDoc ?? '',
    timeLasted: r.timeLasted,
    username: r.username ?? '',
  }));
export type SmSearchRow = z.infer<typeof SmSearchRowSchema>;

export const SmSearchResultSchema = z.object({ items: z.array(SmSearchRowSchema), total: z.number().optional(), hasMore: z.boolean().optional() });

/** One message of sm_shopee_chat_message_list (has senderRole) or sm_tiktok_chat_message_list (sendBy only). */
export const SmMessageSchema = z.object({
  _id: id,
  sendBy: z.string().nullish(),
  senderRole: z.string().nullish(),
  text: z.string().nullish(),
  summary: z.string().nullish(),
  timeChat: z.string(),
  type: z.string().nullish(),
});
export type SmMessage = z.infer<typeof SmMessageSchema>;

export const SmMessageListSchema = z.object({ items: z.array(SmMessageSchema), total: z.number().optional() });

export const SmSellersSchema = z.object({
  data: z.object({
    sellers: z.object({
      items: z.array(z.object({ id: z.string(), name: z.string(), platform: z.string(), sellerId: z.string(), connected: z.boolean() })),
    }),
  }),
});

/**
 * The lines of sm_tiktok_order_get. Its `price` is left out: over a whole order these add up to the total with
 * shipping, whatever the quantities (748 orders, 2026-12-30), so it is not what one piece cost.
 */
export const SmTiktokOrderSchema = z.object({
  data: z.object({
    listItem: z.array(z.object({ productName: z.string().min(1), modelName: z.string().nullish(), sku: z.string().nullish(), quantity: z.number().int().positive() })).min(1),
  }),
});

/** Compact rows of sm_shopee_order_search / sm_tiktok_order_search. */
export const SmOrderRowSchema = z.object({
  orderId: id,
  orderSn: z.string().nullish(),
  shopDoc: z.string().nullish(),
  status: z.string(),
  /** ShopManager's own words for the status. */
  statusText: z.string().nullish(),
  totalAmount: z.number().nonnegative(),
  timeOrder: z.string(),
  trackingNumber: z.string().nullish(),
  itemSummary: z.string().nullish(),
  totalQty: z.number().nullish(),
});
export type SmOrderRow = z.infer<typeof SmOrderRowSchema>;
/** `nextCursor` goes back as `cursor` for the next page. */
export const SmOrderSearchSchema = z.object({ items: z.array(SmOrderRowSchema), total: z.number().optional(), hasMore: z.boolean().optional(), nextCursor: z.string().nullish() });

export const SmProductRowSchema = z.object({
  productId: id,
  name: z.string(),
  sku: z.string().nullish(),
  priceMin: z.number().nonnegative(),
  priceMax: z.number().nonnegative().nullish(),
  stock: z.number().int(),
});
export type SmProductRow = z.infer<typeof SmProductRowSchema>;
export const SmProductSearchSchema = z.object({ items: z.array(SmProductRowSchema), total: z.number().optional(), hasMore: z.boolean().optional() });

/** One row of sm_shopee_review_list / sm_tiktok_review_list (seen live 2026-12-29). No review id and no buyer name. */
export const SmReviewRowSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullish(),
  product: z.object({ id, name: z.string().nullish() }),
  orderCode: id,
  replied: z.boolean(),
  /** Shopee: seconds, as a number. TikTok: milliseconds, as text. */
  time: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]),
});
export type SmReviewRow = z.infer<typeof SmReviewRowSchema>;
/** Shopee pages on with `nextCursor`; TikTok counts pages up to `total`. */
export const SmReviewListSchema = z.object({
  items: z.array(SmReviewRowSchema),
  pagination: z.object({ total: z.number().nullish(), has_more: z.boolean().nullish(), nextCursor: z.string().nullish() }).optional(),
});

/** Results ShopDesk only needs to succeed (chat replies, the unread fetch); their content is not used. */
export const SmReplyResultSchema = z.unknown();
