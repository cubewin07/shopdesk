/** The topics of the word lists in config/topics. Kept apart from them: the renderer uses only the names. */
export const COMPLAINT_TOPICS = ['delivery', 'quality', 'packaging', 'wrong_item', 'service'] as const;
export type ComplaintTopic = (typeof COMPLAINT_TOPICS)[number];
/** `other`: a low rating that names none of the topics, or says nothing. */
export type ComplaintKind = ComplaintTopic | 'other';

export const QUESTION_TOPICS = ['price', 'discount', 'stock', 'induction', 'size', 'material', 'shipping_fee', 'delivery_time', 'order_status', 'warranty', 'returns', 'usage', 'genuine', 'invoice'] as const;
export type QuestionTopic = (typeof QUESTION_TOPICS)[number];
