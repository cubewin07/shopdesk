import { z } from 'zod';

/**
 * Claude's structured answer for one conversation (spec §6.11). Every field is required so the
 * schema works with structured outputs; an empty string means "none".
 */
export const DecisionSchema = z.object({
  action: z.enum(['reply', 'escalate', 'no_reply']),
  /** reply: the message lines; escalate: the draft for the owner, or ''; no_reply: ''. */
  text: z.string().max(2000),
  /** escalate: an escalation category key; otherwise ''. */
  category: z.string().max(40),
  reason: z.string().max(500),
  confidence: z.enum(['high', 'low']),
});

export type Decision = z.infer<typeof DecisionSchema>;
